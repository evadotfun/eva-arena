import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createAssociatedTokenAccountIdempotentInstruction } from '@solana/spl-token';
import {
  Connection,
  Keypair,
  PublicKey,
  TransactionInstruction,
} from '@solana/web3.js';
import BigNumber from 'bignumber.js';
import bs58 from 'bs58';

import { UNITS_PER_USDC } from '../common/constants/usdc';
import accounts from '../const/accounts/accounts';
import { DatabaseService } from '../database/database.service';
import { EvaArenaSDK, getProgramId } from './sdk';
import { EvaArena as EvaArenaProgram, IDL } from './sdk/IDL';

/**
 * EvaProgramService
 *
 * 负责管理 Trench 生命周期的后台 Worker 服务：
 * - 定时创建新 Trench（每 1500 slots）
 * - 在 150 slots 后开始交易（finalize）+ 批量 claimTokens
 * - 在 1350 slots 后清算奖励（settlePrizes）
 * - 在 1355 slots 后关闭池子（closePool）
 */
@Injectable()
export class EvaProgramService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EvaProgramService.name);
  private sdk: EvaArenaSDK;
  private connection: Connection;
  private wallet: anchor.Wallet;
  private isRunning = false;

  // WebSocket slot subscription
  private slotSubscriptionId: number | null = null;
  private lastProcessedSlot = 0;
  private isProcessingSlot = false;
  private readonly SLOT_PROCESS_INTERVAL = 5; // 每 5 个 slot (~2s) 处理一次，避免过于频繁

  // Trench 生命周期配置（单位：slots，1 slot ≈ 400ms）
  private readonly TRENCH_INTERVAL_SLOTS = 1500; // 总周期：1500 slots
  private readonly TRADING_START_SLOTS = 150; // 开始交易：start + 150 slots（投注阶段）
  private readonly POOL_CLOSE_SLOTS = 1355; // 关闭池子：start + 1355 slots（交易结束后）
  private readonly REDIS_KEY_LAST_TRENCH_START_SLOT =
    'eva_program:last_trench_start_slot';
  private readonly REDIS_KEY_LAST_TRENCH_ID = 'eva_program:last_trench_id';
  // Redis TTL: 1 天（毫秒），用于 trench 状态标记（pool_closed, trading_started）
  private readonly REDIS_TRENCH_STATUS_TTL_MS = 24 * 60 * 60 * 1000;

  // 共享 slot 缓存 key（供其他 worker 读取）
  // 格式: { slot: number, timestamp: number }
  public static readonly REDIS_KEY_CURRENT_SLOT = 'eva:current_slot';

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: DatabaseService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  async onModuleInit() {
    this.logger.log('Initializing EvaProgramService...');
    await this.initializeSdk();
    await this.initializeState();

    // 只在特定的 Worker 类型下启动定时任务，避免多个服务重复运行
    // 通过 SERVICE_TYPE 区分服务类型（在各 worker 入口文件中设置）：
    // - worker-indexer: 启用 Trench 生命周期管理
    // - worker-scanner: 启用 Trench 生命周期管理（兜底）
    // - worker-stream: 不启用（只做事件流）
    // - worker-agent: 不启用（只做 AI 交易）
    // - undefined/api: 不启用（主 API 服务）
    const serviceType = this.configService.get<string>('SERVICE_TYPE');
    const cronEnabledServices = ['worker-indexer', 'worker-scanner'];
    const shouldEnableCron = cronEnabledServices.includes(serviceType || '');

    if (shouldEnableCron) {
      await this.startSlotSubscription();
    } else {
      this.logger.log(
        `Slot subscription disabled (SERVICE_TYPE=${serviceType || 'api'})`,
      );
    }
  }

  async onModuleDestroy() {
    this.logger.log('Shutting down EvaProgramService...');
    this.isRunning = false;

    // 清理 WebSocket slot 订阅
    if (this.slotSubscriptionId !== null) {
      try {
        await this.connection.removeSlotChangeListener(this.slotSubscriptionId);
        this.logger.log('Slot subscription removed successfully');
      } catch (error) {
        this.logger.warn(
          `Failed to remove slot subscription: ${error.message}`,
        );
      }
      this.slotSubscriptionId = null;
    }
  }

  /**
   * 从链上获取 Trench 的 prizePoolReservesUsdc
   * @param trenchId - 链上 trenchId (number 或 bigint)
   * @returns prizePoolReservesUsdc (USDC atomic units 字符串)
   */
  async getOnChainPrizePoolReserves(
    trenchId: number | bigint,
  ): Promise<string | null> {
    try {
      const trenchBN = new BN(trenchId.toString());
      const trenchPDA = this.sdk.getTrenchPDA(trenchBN);
      const trenchAccount =
        await this.sdk.program.account.trench.fetch(trenchPDA);

      return trenchAccount.prizePoolReservesUsdc.toString();
    } catch (error) {
      this.logger.error(
        `Failed to fetch on-chain prizePoolReservesUsdc for trench ${trenchId}`,
        error,
      );
      return null;
    }
  }

  private async initializeSdk() {
    // 1. Setup Connection
    const rpcUrl =
      this.configService.get<string>('SOLANA_RPC_URL') ||
      this.configService.get<string>('solana.rpcEndpoint') ||
      'https://api.devnet.solana.com';
    this.connection = new Connection(rpcUrl, 'processed');

    // 2. Setup Wallet - 优先从环境变量读取，否则回退到 accounts 文件
    const adminPrivateKey = this.configService.get<string>(
      'EVA_ADMIN_PRIVATE_KEY',
    );
    let keypair: Keypair;

    if (adminPrivateKey) {
      this.logger.debug('Loading Admin wallet from environment variable...');
      try {
        // 支持两种格式：Base58 编码或 JSON 数组
        if (adminPrivateKey.startsWith('[')) {
          // JSON 数组格式: [1,2,3,...]
          const secretKey = Uint8Array.from(JSON.parse(adminPrivateKey));
          keypair = Keypair.fromSecretKey(secretKey);
        } else {
          // Base58 编码格式
          const secretKey = bs58.decode(adminPrivateKey);
          keypair = Keypair.fromSecretKey(secretKey);
        }
      } catch (error) {
        this.logger.error(
          `Failed to parse EVA_ADMIN_PRIVATE_KEY: ${error.message}`,
        );
        throw new Error(
          'Invalid EVA_ADMIN_PRIVATE_KEY format. Use Base58 or JSON array.',
        );
      }
    } else {
      throw new Error(
        'EVA_ADMIN_PRIVATE_KEY is required. Please configure it in .env file.',
      );
    }

    this.wallet = new anchor.Wallet(keypair);
    this.logger.log(
      `Initialized with wallet: ${this.wallet.publicKey.toBase58()}`,
    );

    // 3. Setup Provider
    const provider = new anchor.AnchorProvider(this.connection, this.wallet, {
      commitment: 'processed',
    });
    anchor.setProvider(provider);

    // 4. Load Program using imported IDL and dynamic Program ID
    const programId = getProgramId();
    const program = new anchor.Program(
      { ...IDL, address: programId.toBase58() } as any,
      provider,
    ) as unknown as anchor.Program<EvaArenaProgram>;
    this.logger.log(`Program ID: ${programId.toBase58()}`);

    // 5. Initialize SDK
    this.sdk = new EvaArenaSDK(program, provider);
    this.logger.log('EvaArenaSDK initialized successfully');
  }

  private async initializeState() {
    try {
      // 1. Fetch GlobalState to get total_trenches
      const globalStatePDA = this.sdk.getGlobalStatePDA();
      const globalState =
        await this.sdk.program.account.globalState.fetch(globalStatePDA);
      const onChainTotalTrenches = globalState.totalTrenches.toNumber();

      this.logger.log(`On-chain total trenches: ${onChainTotalTrenches}`);

      if (onChainTotalTrenches > 0) {
        // If trenches exist, fetch the latest one to get its start slot
        const latestTrenchId = new anchor.BN(onChainTotalTrenches);
        const trenchPDA = this.sdk.getTrenchPDA(latestTrenchId);
        const trenchAccount =
          await this.sdk.program.account.trench.fetch(trenchPDA);

        const startSlot = trenchAccount.biddingStartBlock.toNumber();

        // Update Redis with on-chain data
        await Promise.all([
          this.cacheManager.set(
            this.REDIS_KEY_LAST_TRENCH_ID,
            onChainTotalTrenches,
            0,
          ),
          this.cacheManager.set(
            this.REDIS_KEY_LAST_TRENCH_START_SLOT,
            startSlot,
            0,
          ),
        ]);

        this.logger.log(
          `Synced state from chain: ID=${onChainTotalTrenches}, StartSlot=${startSlot}`,
        );
      } else {
        // If no trenches, initialize Redis to 0 if not set
        const lastId = await this.cacheManager.get<number>(
          this.REDIS_KEY_LAST_TRENCH_ID,
        );
        if (lastId === undefined || lastId === null) {
          await this.cacheManager.set(this.REDIS_KEY_LAST_TRENCH_ID, 0, 0);
          const currentSlot = await this.connection.getSlot();
          await this.cacheManager.set(
            this.REDIS_KEY_LAST_TRENCH_START_SLOT,
            currentSlot,
            0,
          );
          this.logger.log(
            `Initialized fresh state: ID=0, StartSlot=${currentSlot}`,
          );
        }
      }
    } catch (error) {
      this.logger.error(`Failed to sync state from chain: ${error}`);
    }
  }

  /**
   * 启动 WebSocket slot 订阅
   * 使用 connection.onSlotChange() 订阅 slot 变化事件
   */
  private async startSlotSubscription() {
    this.isRunning = true;
    this.logger.log('Starting WebSocket slot subscription...');

    try {
      // 首次运行时立即执行一次任务
      const initialSlot = await this.connection.getSlot();
      this.lastProcessedSlot = initialSlot;
      await this.processSlotUpdate(initialSlot);

      // 订阅 slot 变化
      this.slotSubscriptionId = this.connection.onSlotChange((slotInfo) => {
        this.handleSlotUpdate(slotInfo.slot);
      });

      this.logger.log(
        `✅ Slot subscription started successfully (subscriptionId: ${this.slotSubscriptionId})`,
      );
    } catch (error) {
      this.logger.error(
        `❌ Failed to start slot subscription: ${error.message}`,
      );
      // 如果 WebSocket 订阅失败，可以考虑 fallback 到轮询
      this.logger.warn(
        'WebSocket subscription failed, service will not receive slot updates',
      );
    }
  }

  /**
   * 处理 slot 更新事件（带节流）
   * 避免过于频繁的任务执行
   */
  private handleSlotUpdate(slot: number) {
    // 更新共享 slot 缓存（供 eva-agent 等其他服务读取，减少 RPC 调用）
    // 使用异步写入，不阻塞主逻辑
    this.updateSharedSlotCache(slot).catch((err) => {
      this.logger.debug(`Failed to update shared slot cache: ${err.message}`);
    });

    // 节流：每 SLOT_PROCESS_INTERVAL 个 slot 处理一次
    if (slot - this.lastProcessedSlot < this.SLOT_PROCESS_INTERVAL) {
      return;
    }

    // 防止并发处理
    if (this.isProcessingSlot) {
      return;
    }

    this.lastProcessedSlot = slot;
    this.processSlotUpdate(slot).catch((error) => {
      this.logger.error(`❌ Error processing slot ${slot}: ${error.message}`);
    });
  }

  /**
   * 更新共享 slot 缓存到 Redis
   * 供 eva-agent 等其他 worker 读取，减少 getSlot RPC 调用
   */
  private async updateSharedSlotCache(slot: number): Promise<void> {
    const data = JSON.stringify({
      slot,
      timestamp: Date.now(),
    });
    // TTL 10 秒，如果 WebSocket 断开，其他服务会 fallback 到 RPC
    await this.cacheManager.set(
      EvaProgramService.REDIS_KEY_CURRENT_SLOT,
      data,
      10000,
    );
  }

  /**
   * 小延迟工具函数（用于批量操作间的延迟）
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 处理 slot 更新，执行相关任务
   */
  private async processSlotUpdate(currentSlot: number) {
    if (!this.sdk || !this.isRunning) {
      return;
    }

    this.isProcessingSlot = true;

    try {
      const lastSlot =
        (await this.cacheManager.get<number>(
          this.REDIS_KEY_LAST_TRENCH_START_SLOT,
        )) || 0;
      const lastIdRaw =
        (await this.cacheManager.get<number>(this.REDIS_KEY_LAST_TRENCH_ID)) ||
        0;

      this.logger.debug(
        `Checking slots: Current ${currentSlot}, Last Start ${lastSlot}, Diff ${currentSlot - lastSlot}`,
      );

      // 1. Check if we need to start trading (at start + TRADING_START_SLOTS)
      const tradingStartedKey = `eva_program:trading_started:${lastIdRaw}`;
      const isTradingStarted =
        await this.cacheManager.get<boolean>(tradingStartedKey);

      if (
        !isTradingStarted &&
        lastSlot > 0 &&
        currentSlot >= lastSlot + this.TRADING_START_SLOTS
      ) {
        this.logger.log(
          `Starting trading for Trench ${lastIdRaw} at slot ${currentSlot} (Target: ${lastSlot + this.TRADING_START_SLOTS})`,
        );
        try {
          if (lastIdRaw > 0) {
            const tx = await this.sdk.finalize(new anchor.BN(lastIdRaw));
            const signature = await this.connection.sendTransaction(
              new anchor.web3.Transaction().add(tx),
              [this.wallet.payer],
            );
            this.logger.log(
              `✅ Trading started for Trench ${lastIdRaw}! Tx: ${signature}`,
            );
            await this.cacheManager.set(
              tradingStartedKey,
              true,
              this.REDIS_TRENCH_STATUS_TTL_MS,
            );
            // Note: batchClaimTokens 现在由 EvaEventHandlersService 在监听到 FinalizeEvent 后触发
          }
        } catch (error) {
          this.logger.error(
            `❌ Failed to start trading for Trench ${lastIdRaw}`,
            error,
          );
        }
      }

      // Note: settlePrizes 现在由 EvaEventHandlersService 在监听到 ClosePoolEvent 后触发
      console.log('currentSlot', {
        currentSlot,
        lastSlot,
        interval: this.TRENCH_INTERVAL_SLOTS,
      });
      // 2. Logic for creating NEW trench (every 1500 slots)
      if (currentSlot - lastSlot >= this.TRENCH_INTERVAL_SLOTS) {
        const newIdRaw = lastIdRaw + 1;
        const newId = new anchor.BN(newIdRaw);
        const initialReserves = new anchor.BN(1_000_000_000); // 1B tokens

        this.logger.log(
          `Creating Trench with ID: ${newId.toString()} at slot ${currentSlot}...`,
        );

        const tx = await this.sdk.createTrench(newId, initialReserves);

        this.logger.log(`✅ Trench created successfully! Tx: ${tx}`);

        // Update Redis state for NEW trench
        await this.cacheManager.set(this.REDIS_KEY_LAST_TRENCH_ID, newIdRaw, 0);
        await this.cacheManager.set(
          this.REDIS_KEY_LAST_TRENCH_START_SLOT,
          currentSlot,
          0,
        );
        this.logger.log(
          `Updated Redis: ID=${newIdRaw}, StartSlot=${currentSlot}`,
        );
      }

      // 3. Logic for closing current trench (at start + POOL_CLOSE_SLOTS, after trading ends)
      if (lastIdRaw > 0) {
        const closedKey = `eva_program:pool_closed:${lastIdRaw}`;
        const isClosed = await this.cacheManager.get<boolean>(closedKey);

        if (!isClosed && currentSlot >= lastSlot + this.POOL_CLOSE_SLOTS) {
          this.logger.log(
            `Closing pool for Trench ${lastIdRaw} at slot ${currentSlot} (Target: ${lastSlot} + ${this.POOL_CLOSE_SLOTS})`,
          );
          try {
            const tx = await this.sdk.closePool(new anchor.BN(lastIdRaw));
            const signature = await this.connection.sendTransaction(
              new anchor.web3.Transaction().add(tx),
              [this.wallet.payer],
            );
            this.logger.log(
              `✅ Pool closed for Trench ${lastIdRaw}! Tx: ${signature}`,
            );
            await this.cacheManager.set(
              closedKey,
              true,
              this.REDIS_TRENCH_STATUS_TTL_MS,
            );
          } catch (error) {
            this.logger.error(
              `❌ Failed to close pool for Trench ${lastIdRaw}`,
              error,
            );
          }
        }
      }
    } catch (error) {
      this.logger.error('❌ Failed to process slot update', error);
    } finally {
      this.isProcessingSlot = false;
    }
  }

  /**
   * 批量为所有参与者调用 claimTokens
   * 在 finalize 后执行，按比例分配代币给所有投注人
   * 由 EvaEventHandlersService 在监听到 FinalizeEvent 后调用
   */
  async batchClaimTokens(trenchIdRaw: number) {
    try {
      // 从数据库查询该 trench 的所有参与者
      const participants = await this.prisma.trenchParticipant.findMany({
        where: {
          trench: { trenchId: BigInt(trenchIdRaw) },
          isClaimed: false,
          depositedUsdc: { not: '0' },
        },
      });

      if (participants.length === 0) {
        this.logger.log(`No participants to claim for Trench ${trenchIdRaw}`);
        return;
      }

      this.logger.log(
        `Batch claiming tokens for ${participants.length} participants in Trench ${trenchIdRaw}`,
      );

      const trenchBN = new anchor.BN(trenchIdRaw);
      const trenchTokenVault = this.sdk.getTrenchTokenVault(trenchBN);
      const tokenMint = this.sdk.getTokenMint(trenchBN);

      const BATCH_SIZE = 6;
      let successCount = 0;
      let failCount = 0;

      for (let i = 0; i < participants.length; i += BATCH_SIZE) {
        const batch = participants.slice(i, i + BATCH_SIZE);
        const instructions: TransactionInstruction[] = [];

        for (const participant of batch) {
          try {
            const userPubkey = new PublicKey(participant.userAddress);
            const userTokenAccount = this.sdk.getUserTokenAccount(
              trenchBN,
              userPubkey,
            );

            // 创建用户的 ATA 账户（如果不存在）
            const createAtaIx =
              createAssociatedTokenAccountIdempotentInstruction(
                this.wallet.payer.publicKey, // payer
                userTokenAccount, // ata
                userPubkey, // owner
                tokenMint, // mint
              );
            instructions.push(createAtaIx);

            const ix = await this.sdk.claimTokens(
              trenchBN,
              userPubkey,
              trenchTokenVault,
              userTokenAccount,
            );
            instructions.push(ix);
          } catch (error) {
            this.logger.warn(
              `Failed to create claimTokens instruction for ${participant.userAddress}: ${error.message}`,
            );
            failCount++;
          }
        }

        if (instructions.length > 0) {
          try {
            const tx = new anchor.web3.Transaction().add(...instructions);
            const signature = await this.connection.sendTransaction(tx, [
              this.wallet.payer,
            ]);
            this.logger.log(
              `✅ Batch claim tx sent for ${instructions.length} participants: ${signature}`,
            );
            successCount += instructions.length;
          } catch (error) {
            this.logger.error(
              `❌ Failed to send batch claim tx: ${error.message}`,
            );
            failCount += instructions.length;
          }
        }

        // 小延迟避免 RPC 限制
        if (i + BATCH_SIZE < participants.length) {
          await this.delay(500);
        }
      }

      this.logger.log(
        `Batch claim completed for Trench ${trenchIdRaw}: ${successCount} success, ${failCount} failed`,
      );
    } catch (error) {
      this.logger.error(
        `❌ Failed to batch claim tokens for Trench ${trenchIdRaw}`,
        error,
      );
    }
  }

  /**
   * 清算奖励分配
   * 清算规则：
   * - 总奖金池 = 80% 的初始 USDC + Bonding Curve 撤池获得的 USDC
   * - Top 1 Token 持有者：50% 的总奖金
   * - Top 2 Token 持有者：30% 的总奖金
   * - Top 3 Token 持有者：15% 的总奖金
   * - 剩余 Holders：按比例分配 5% 的总奖金
   * 由 EvaEventHandlersService 在监听到 ClosePoolEvent 后调用
   */
  async settlePrizes(trenchIdRaw: number) {
    try {
      const trench = await this.prisma.trench.findFirst({
        where: { trenchId: BigInt(trenchIdRaw) },
      });

      if (!trench) {
        this.logger.warn(`Trench ${trenchIdRaw} not found in database`);
        return;
      }

      // if (trench.isPrizeSettled) {
      //   this.logger.debug(`Prizes already settled for Trench ${trenchIdRaw}`);
      //   return;
      // }

      // 2. 从链上获取 trench 账户数据（获取最新的 prizePoolReservesUsdc）
      const trenchBN = new BN(trenchIdRaw);
      const trenchPDA = this.sdk.getTrenchPDA(trenchBN);
      const trenchAccount =
        await this.sdk.program.account.trench.fetch(trenchPDA);

      const totalPrizePool = new BigNumber(
        trenchAccount.prizePoolReservesUsdc.toString(),
      );

      // 最小奖池阈值：1000 atomic units (0.001 USDC)，低于此值不分发
      const MIN_PRIZE_POOL_UNITS = 1000;

      if (
        totalPrizePool.isZero() ||
        totalPrizePool.isLessThan(MIN_PRIZE_POOL_UNITS)
      ) {
        this.logger.log(
          `Prize pool too small for Trench ${trenchIdRaw} (${totalPrizePool.toFixed(0)} USDC units), skipping distribution`,
        );
        await this.prisma.trench.update({
          where: { id: trench.id },
          data: {
            isPrizeSettled: true,
            settledAt: new Date(),
            totalPrizePool: totalPrizePool.toFixed(0),
          },
        });
        return;
      }

      this.logger.log(
        `Settling prizes for Trench ${trenchIdRaw}: ` +
          `prizePool=${totalPrizePool.dividedBy(UNITS_PER_USDC).toFixed(2)} USDC`,
      );

      // 4. 查询所有参与者
      const allParticipants = await this.prisma.trenchParticipant.findMany({
        where: {
          trenchId: trench.id,
        },
      });

      // 在 JavaScript 层面过滤 tokenBalance > 0 的参与者（确保数值比较）
      const participants = allParticipants
        .filter((p) => new BigNumber(p.tokenBalance || '0').isGreaterThan(0))
        .sort((a, b) => {
          const balanceA = new BigNumber(a.tokenBalance);
          const balanceB = new BigNumber(b.tokenBalance);
          return balanceB.comparedTo(balanceA);
        });

      this.logger.log(
        `Trench ${trenchIdRaw}: ${allParticipants.length} total participants, ${participants.length} with positive token balance`,
      );

      if (participants.length === 0) {
        this.logger.log(
          `No token holders for Trench ${trenchIdRaw}, skipping prize distribution`,
        );
        await this.prisma.trench.update({
          where: { id: trench.id },
          data: {
            isPrizeSettled: true,
            settledAt: new Date(),
            totalPrizePool: totalPrizePool.toFixed(0),
          },
        });
        return;
      }

      // 5. 计算奖励分配
      const prizeDistribution = this.calculatePrizeDistribution(
        totalPrizePool,
        participants,
      );

      // 6. 更新数据库中的 rank 和 prizeAmount
      const updatePromises = prizeDistribution.map((dist, index) =>
        this.prisma.trenchParticipant.update({
          where: { id: dist.participantId },
          data: {
            rank: index + 1,
            prizeAmount: dist.prizeAmount,
            isPrizeSettled: true,
          },
        }),
      );
      await Promise.all(updatePromises);

      // 7. 更新 trench 状态
      await this.prisma.trench.update({
        where: { id: trench.id },
        data: {
          isPrizeSettled: true,
          settledAt: new Date(),
          totalPrizePool: totalPrizePool.toFixed(0),
        },
      });

      this.logger.log(
        `Prize calculation completed for Trench ${trenchIdRaw}: ${prizeDistribution.length} winners`,
      );

      // 8. 调用 distributePrize 链上分发奖励
      await this.executeDistributePrize(trenchIdRaw, prizeDistribution);
    } catch (error) {
      this.logger.error(
        `❌ Failed to settle prizes for Trench ${trenchIdRaw}`,
        error,
      );
      throw error;
    }
  }

  /**
   * 计算奖励分配
   * - Top 1: 50%
   * - Top 2: 30%
   * - Top 3: 15%
   * - 剩余 Holders: 按比例分配 5%
   */
  private calculatePrizeDistribution(
    totalPrizePool: BigNumber,
    participants: Array<{
      id: number;
      userAddress: string;
      tokenBalance: string;
    }>,
  ): Array<{
    participantId: number;
    userAddress: string;
    prizeAmount: string;
  }> {
    const distribution: Array<{
      participantId: number;
      userAddress: string;
      prizeAmount: string;
    }> = [];

    // Top 3 奖励比例
    const TOP_PRIZES = [
      { rank: 1, percentage: 0.5 }, // 50%
      { rank: 2, percentage: 0.3 }, // 30%
      { rank: 3, percentage: 0.15 }, // 15%
    ];
    const REMAINING_PERCENTAGE = 0.05; // 5% 给剩余 holders

    // 分配 Top 3 奖励
    for (let i = 0; i < Math.min(3, participants.length); i++) {
      const participant = participants[i];
      const prizeAmount = totalPrizePool
        .multipliedBy(TOP_PRIZES[i].percentage)
        .integerValue(BigNumber.ROUND_DOWN);

      // 只有奖励金额大于 0 才添加
      if (prizeAmount.isGreaterThan(0)) {
        distribution.push({
          participantId: participant.id,
          userAddress: participant.userAddress,
          prizeAmount: prizeAmount.toFixed(0),
        });
      }
    }

    // 分配剩余 5% 给其他 holders（按持有量比例）
    if (participants.length > 3) {
      const remainingParticipants = participants.slice(3);
      const remainingPrizePool =
        totalPrizePool.multipliedBy(REMAINING_PERCENTAGE);

      // 计算剩余 holders 的总 token 持有量
      const totalRemainingTokens = remainingParticipants.reduce(
        (sum, p) => sum.plus(new BigNumber(p.tokenBalance)),
        new BigNumber(0),
      );

      if (!totalRemainingTokens.isZero()) {
        for (const participant of remainingParticipants) {
          const tokenBalance = new BigNumber(participant.tokenBalance);
          const share = tokenBalance.dividedBy(totalRemainingTokens);
          const prizeAmount = remainingPrizePool
            .multipliedBy(share)
            .integerValue(BigNumber.ROUND_DOWN);

          // 只有奖励金额大于 0 才添加
          if (prizeAmount.isGreaterThan(0)) {
            distribution.push({
              participantId: participant.id,
              userAddress: participant.userAddress,
              prizeAmount: prizeAmount.toFixed(0),
            });
          }
        }
      }
    }

    return distribution;
  }

  /**
   * 手动同步缺失的 Trench 到数据库
   * 从链上读取指定 trenchId 的数据并插入数据库
   * @param trenchIdRaw - 要同步的 trench ID
   * @returns 同步后的 trench 记录
   */
  async syncMissingTrench(trenchIdRaw: number) {
    this.logger.log(`Syncing missing Trench ${trenchIdRaw} from chain...`);

    // 1. 检查数据库中是否已存在
    const existing = await this.prisma.trench.findFirst({
      where: { trenchId: BigInt(trenchIdRaw) },
    });

    if (existing) {
      this.logger.warn(`Trench ${trenchIdRaw} already exists in database`);
      return existing;
    }

    // 2. 从链上获取 trench 账户数据
    const trenchBN = new BN(trenchIdRaw);
    const trenchPDA = this.sdk.getTrenchPDA(trenchBN);

    let trenchAccount;
    try {
      trenchAccount = await this.sdk.program.account.trench.fetch(trenchPDA);
    } catch (error) {
      this.logger.error(
        `Failed to fetch Trench ${trenchIdRaw} from chain: ${error.message}`,
      );
      throw new Error(`Trench ${trenchIdRaw} not found on chain`);
    }

    // 3. 映射链上状态到数据库状态
    const statusMap: Record<string, 'BIDDING' | 'TRADING' | 'ENDED'> = {
      bidding: 'BIDDING',
      trading: 'TRADING',
      ended: 'ENDED',
    };
    const onChainStatus = Object.keys(trenchAccount.status)[0].toLowerCase();
    const dbStatus = statusMap[onChainStatus] || 'BIDDING';

    // 4. 获取 token vault 地址
    const tokenVault = await this.sdk.getTrenchTokenVault(trenchBN);

    // 5. 创建数据库记录
    const trench = await this.prisma.trench.create({
      data: {
        trenchId: BigInt(trenchIdRaw),
        trenchPda: trenchPDA.toBase58(),
        creator: trenchAccount.creator.toBase58(),
        status: dbStatus,
        tokenMint: trenchAccount.tokenMint.toBase58(),
        tokenVault: tokenVault.toBase58(),
        tokenDecimals: 6, // 代币 6 位精度
        totalDepositedUsdc: trenchAccount.totalDepositedUsdc.toString(),
        virtualUsdcReserves: trenchAccount.virtualUsdcReserves.toString(),
        virtualTokenReserves: trenchAccount.virtualTokenReserves.toString(),
        realUsdcReserves: trenchAccount.realUsdcReserves.toString(),
        realTokenReserves: trenchAccount.realTokenReserves.toString(),
        initialVirtualTokenReserves:
          trenchAccount.initialVirtualTokenReserves.toString(),
        prizePoolReservesUsdc: trenchAccount.prizePoolReservesUsdc.toString(),
        biddingStartBlock: BigInt(trenchAccount.biddingStartBlock.toString()),
        biddingEndBlock: BigInt(trenchAccount.biddingEndBlock.toString()),
        tradingEndBlock: BigInt(trenchAccount.tradingEndBlock.toString()),
        startTime: new Date(trenchAccount.startTime.toNumber() * 1000),
      },
    });

    this.logger.log(
      `✅ Successfully synced Trench ${trenchIdRaw} to database. ` +
        `PDA: ${trenchPDA.toBase58()}, Status: ${dbStatus}`,
    );

    return trench;
  }

  /**
   * 批量同步缺失的 Trench 到数据库
   * @param fromId - 起始 trench ID
   * @param toId - 结束 trench ID (包含)
   */
  async syncMissingTrenches(fromId: number, toId: number) {
    const results: { id: number; success: boolean; error?: string }[] = [];

    for (let id = fromId; id <= toId; id++) {
      try {
        await this.syncMissingTrench(id);
        results.push({ id, success: true });
      } catch (error) {
        results.push({ id, success: false, error: error.message });
      }
    }

    const successCount = results.filter((r) => r.success).length;
    const failCount = results.filter((r) => !r.success).length;

    this.logger.log(
      `Batch sync completed: ${successCount} success, ${failCount} failed`,
    );

    return results;
  }

  /**
   * 检查数据库与链上的 trench 同步状态
   * @returns 缺失的 trench ID 列表
   */
  async checkMissingTrenches(): Promise<number[]> {
    // 1. 获取链上 total trenches
    const globalStatePDA = this.sdk.getGlobalStatePDA();
    const globalState =
      await this.sdk.program.account.globalState.fetch(globalStatePDA);
    const onChainTotal = globalState.totalTrenches.toNumber();

    // 2. 获取数据库中的所有 trench IDs
    const dbTrenches = await this.prisma.trench.findMany({
      select: { trenchId: true },
    });
    const dbTrenchIds = new Set(dbTrenches.map((t) => Number(t.trenchId)));

    // 3. 找出缺失的 IDs
    const missing: number[] = [];
    for (let id = 1; id <= onChainTotal; id++) {
      if (!dbTrenchIds.has(id)) {
        missing.push(id);
      }
    }

    this.logger.log(
      `Chain has ${onChainTotal} trenches, DB has ${dbTrenches.length}. Missing: ${missing.length > 0 ? missing.join(', ') : 'none'}`,
    );

    return missing;
  }

  /**
   * 自动修复所有缺失的 Trench
   */
  async autoRepairMissingTrenches() {
    const missing = await this.checkMissingTrenches();

    if (missing.length === 0) {
      this.logger.log('No missing trenches to repair');
      return { repaired: 0, missing: [] };
    }

    this.logger.log(`Found ${missing.length} missing trenches, repairing...`);

    const results = [];
    for (const id of missing) {
      try {
        await this.syncMissingTrench(id);
        results.push({ id, success: true });
      } catch (error) {
        results.push({ id, success: false, error: error.message });
      }
    }

    return {
      repaired: results.filter((r) => r.success).length,
      failed: results.filter((r) => !r.success),
      missing,
    };
  }
  /**
   * 手动执行奖励分发（供管理员接口调用）
   * @param trenchIdRaw - Trench 的链上 ID
   * @returns 分发结果
   */
  async manualDistributePrize(trenchIdRaw: number): Promise<{
    success: boolean;
    message: string;
    winnersCount?: number;
    totalPrizePool?: string;
  }> {
    try {
      // 1. 检查 trench 是否存在
      const trench = await this.prisma.trench.findFirst({
        where: { trenchId: BigInt(trenchIdRaw) },
      });

      if (!trench) {
        return {
          success: false,
          message: `Trench ${trenchIdRaw} not found in database`,
        };
      }
      console.log('trench', trench);
      // 2. 检查是否已经分发过
      // if (trench.isPrizeSettled) {
      //   return {
      //     success: false,
      //     message: `Prizes already distributed for Trench ${trenchIdRaw}`,
      //   };
      // }

      // 3. 检查 trench 状态是否已结束
      if (trench.status !== 'ENDED') {
        return {
          success: false,
          message: `Trench ${trenchIdRaw} is not in ENDED status (current: ${trench.status})`,
        };
      }

      // 4. 执行分发
      this.logger.log(
        `Manual prize distribution triggered for Trench ${trenchIdRaw}`,
      );
      await this.settlePrizes(trenchIdRaw);

      // 5. 查询分发结果
      const updatedTrench = await this.prisma.trench.findFirst({
        where: { trenchId: BigInt(trenchIdRaw) },
      });

      const winnersCount = await this.prisma.trenchParticipant.count({
        where: {
          trenchId: trench.id,
          isPrizeSettled: true,
          prizeAmount: { not: '0' },
        },
      });

      return {
        success: true,
        message: `Successfully distributed prizes for Trench ${trenchIdRaw}`,
        winnersCount,
        totalPrizePool: updatedTrench?.totalPrizePool || '0',
      };
    } catch (error) {
      this.logger.error(
        `Manual prize distribution failed for Trench ${trenchIdRaw}`,
        error,
      );
      return {
        success: false,
        message: `Failed to distribute prizes: ${error.message}`,
      };
    }
  }

  /**
   * 执行链上 distributePrize 分发奖励
   */
  private async executeDistributePrize(
    trenchIdRaw: number,
    distribution: Array<{
      participantId: number;
      userAddress: string;
      prizeAmount: string;
    }>,
  ) {
    // 过滤出奖励金额大于 0 的参与者
    const validDistribution = distribution.filter((d) =>
      new BigNumber(d.prizeAmount).isGreaterThan(0),
    );

    if (validDistribution.length === 0) {
      this.logger.log(
        `No valid prizes to distribute for Trench ${trenchIdRaw}`,
      );
      return;
    }

    // 打印详细的分发信息
    this.logger.log(
      `Distributing prizes for Trench ${trenchIdRaw}: ${validDistribution.length} winners`,
    );
    for (const d of validDistribution) {
      this.logger.debug(
        `${d.userAddress}: ${d.prizeAmount} USDC units (${new BigNumber(d.prizeAmount).dividedBy(UNITS_PER_USDC).toFixed(2)} USDC)`,
      );
    }

    // 计算总分发金额
    const totalDistributeAmount = validDistribution.reduce(
      (sum, d) => sum.plus(new BigNumber(d.prizeAmount)),
      new BigNumber(0),
    );
    this.logger.log(
      `Total distribution amount: ${totalDistributeAmount.toFixed(0)} USDC units (${totalDistributeAmount.dividedBy(UNITS_PER_USDC).toFixed(2)} USDC)`,
    );

    // 检查链上 trench USDC vault 余额
    const trenchBN = new BN(trenchIdRaw);
    const usdcMint = new PublicKey(this.configService.get<string>('usdc.mint'));
    const trenchUsdcVault = this.sdk.getTrenchUsdcVault(trenchBN, usdcMint);
    const vaultBalance = await this.sdk.getUsdcBalance(
      usdcMint,
      trenchUsdcVault,
    );
    this.logger.log(
      `Trench USDC vault balance: ${vaultBalance.toString()} USDC units (${new BigNumber(vaultBalance.toString()).dividedBy(UNITS_PER_USDC).toFixed(2)} USDC)`,
    );

    // 如果 trench USDC vault 余额不足，跳过分发
    if (
      new BigNumber(vaultBalance.toString()).isLessThan(totalDistributeAmount)
    ) {
      this.logger.warn(
        `Trench ${trenchIdRaw} has insufficient USDC balance for distribution. ` +
          `Required: ${totalDistributeAmount.toFixed(0)}, Available: ${vaultBalance.toString()}`,
      );
      return;
    }

    // 分批处理（每批最多 10 个）
    const BATCH_SIZE = 10;
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < validDistribution.length; i += BATCH_SIZE) {
      const batch = validDistribution.slice(i, i + BATCH_SIZE);

      // 构建包含 winner、amount、winnerUsdcAccount 的分发信息
      const prizeEntries = batch.map((d) => {
        const winner = new PublicKey(d.userAddress);
        const winnerUsdcAccount = this.sdk.getUserUsdcAccount(usdcMint, winner);
        return {
          winner,
          amount: new BN(d.prizeAmount),
          winnerUsdcAccount,
        };
      });

      this.logger.log(
        `Sending batch ${Math.floor(i / BATCH_SIZE) + 1}: ${batch.map((d) => `${d.userAddress.slice(0, 8)}:${d.prizeAmount}`).join(', ')}`,
      );

      try {
        const instructions = await this.sdk.distributePrizeBatch(
          trenchBN,
          prizeEntries,
        );
        const tx = new anchor.web3.Transaction();
        for (const ix of instructions) {
          tx.add(ix);
        }
        const signature = await this.connection.sendTransaction(tx, [
          this.wallet.payer,
        ]);

        this.logger.log(
          `✅ Distributed prizes to ${batch.length} winners: ${signature}`,
        );
        successCount += batch.length;
      } catch (error) {
        this.logger.error(
          `❌ Failed to distribute prizes batch: ${error.message}`,
        );
        failCount += batch.length;
      }

      // 小延迟避免 RPC 限制
      if (i + BATCH_SIZE < validDistribution.length) {
        await this.delay(500);
      }
    }

    this.logger.log(
      `Prize distribution completed for Trench ${trenchIdRaw}: ${successCount} success, ${failCount} failed`,
    );
  }
}
