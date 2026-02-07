import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SyncType } from '@prisma/client';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { AccountChangeCallback, Connection, PublicKey } from '@solana/web3.js';

import { UNITS_PER_USDC } from '../common/constants/usdc';
import { DatabaseService } from '../database/database.service';
import {
  EventBusChannel,
  EventBusService,
  WalletCreatedEvent,
} from '../realtime/event-bus.service';
import { RedisService } from '../redis/redis.service';
import { WalletService } from '../wallet/wallet.service';

// Redis 缓存 key 前缀，用于标记已处理的签名
const WALLET_SOLVED_SIGNATURE_PREFIX = 'wallet:solved_sig:';
// 缓存过期时间（秒）
const WALLET_SOLVED_SIGNATURE_TTL = 300;

// Redis 缓存 key 前缀，用于记录每个钱包 Stream 最后处理的 slot
// Scanner 检查此 key，跳过 Stream 已处理的 slot
const WALLET_STREAM_SLOT_PREFIX = 'wallet:stream_slot:';
// Slot 记录的有效期（秒）- 超过此时间认为 Stream 可能断连
const WALLET_STREAM_SLOT_TTL = 120; // 2 分钟

/**
 * Wallet Stream Service
 * 使用 WebSocket accountSubscribe 订阅用户钱包 USDC 余额变化，实时检测充值提现
 */
@Injectable()
export class WalletStreamService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WalletStreamService.name);
  private connection: Connection;
  private isRunning = false;
  private reconnectAttempts = 0;
  private lastSlotTime = Date.now();
  private usdcMint: PublicKey | null = null;

  // 钱包订阅管理 - 订阅的是 USDC ATA 账户
  private walletSubscriptions: Map<
    string,
    { userId: string; subscriptionId: number; ataAddress: string }
  > = new Map();

  // Configuration
  private readonly MAX_RECONNECT_DELAY_S = 60;
  private readonly SLOT_TIMEOUT_MS = 30000; // 30 seconds without slot update = connection dead
  private readonly HEALTH_CHECK_INTERVAL_MS = 10000; // Check every 10 seconds
  private readonly SUBSCRIPTION_BATCH_SIZE = 50; // 每批订阅的钱包数量

  private isReconnecting = false;
  private healthCheckTimer: NodeJS.Timeout | null = null;
  private slotSubscriptionId: number | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: DatabaseService,
    private readonly redisService: RedisService,
    private readonly walletService: WalletService,
    private readonly eventBusService: EventBusService,
  ) {}

  async onModuleInit() {
    const rpcUrl =
      this.configService.get<string>('solana.rpcEndpoint') ||
      this.configService.get<string>('SOLANA_RPC_ENDPOINT') ||
      'https://api.devnet.solana.com';

    // WebSocket URL: 优先使用配置的 wsEndpoint，否则从 rpcUrl 推导
    const wsUrl =
      this.configService.get<string>('solana.wsEndpoint') ||
      this.configService.get<string>('SOLANA_WS_ENDPOINT') ||
      rpcUrl.replace('https://', 'wss://').replace('http://', 'ws://');

    this.connection = new Connection(rpcUrl, {
      wsEndpoint: wsUrl,
      commitment: 'confirmed',
    });

    // Initialize USDC mint
    const usdcMintStr = this.configService.get<string>('usdc.mint');
    if (usdcMintStr) {
      this.usdcMint = new PublicKey(usdcMintStr);
      this.logger.log(`USDC Mint: ${usdcMintStr}`);
    } else {
      this.logger.warn('USDC mint not configured, wallet stream will not work');
      return;
    }

    this.logger.log(`WalletStreamService initialized (USDC mode).`);
    this.logger.log(`RPC URL: ${rpcUrl}`);
    this.logger.log(`WebSocket URL: ${wsUrl}`);

    // Initialize sync state
    await this.initializeSyncState();

    // Subscribe to wallet created events via Redis EventBus
    await this.subscribeToWalletCreatedEvents();

    // Start the stream
    this.logger.log('Starting Wallet Stream...');
    await this.startStream();
  }

  /**
   * 订阅钱包创建事件（通过 Redis EventBus）
   */
  private async subscribeToWalletCreatedEvents() {
    await this.eventBusService.subscribe(
      EventBusChannel.WALLET_CREATED,
      (event: WalletCreatedEvent) => {
        this.handleWalletCreated(event);
      },
    );
    this.logger.log('Subscribed to WALLET_CREATED events via EventBus');
  }

  async onModuleDestroy() {
    this.logger.log('Shutting down Wallet Stream...');
    await this.stopStream();
  }

  // ============== 同步状态管理 ==============

  private async initializeSyncState() {
    const state = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.WALLET_STREAM, userId: null },
    });

    if (!state) {
      await this.prisma.blockSyncState.create({
        data: {
          type: SyncType.WALLET_STREAM,
          userId: null,
          lastSyncedSlot: BigInt(0),
          lastSyncedSignature: null,
          syncStatus: 'idle',
          totalTxParsed: BigInt(0),
        },
      });
      this.logger.log('Initialized WALLET_STREAM sync state.');
    } else {
      this.logger.log(
        `WALLET_STREAM sync state found. Status: ${state.syncStatus}`,
      );
    }
  }

  private async updateSyncState(status: string, totalParsed?: bigint) {
    const data: any = { syncStatus: status };
    if (totalParsed !== undefined) {
      data.totalTxParsed = totalParsed;
    }

    await this.prisma.blockSyncState.updateMany({
      where: { type: SyncType.WALLET_STREAM, userId: null },
      data,
    });
  }

  // ============== Stream 控制 ==============

  async startStream() {
    if (this.isRunning) {
      this.logger.warn('Stream is already running');
      return;
    }

    this.isRunning = true;
    await this.connect();
    this.startHealthCheck();
  }

  async stopStream() {
    this.isRunning = false;
    this.stopHealthCheck();

    // 取消所有钱包订阅
    for (const [address, sub] of this.walletSubscriptions) {
      try {
        await this.connection.removeAccountChangeListener(sub.subscriptionId);
        this.logger.debug(`Unsubscribed from wallet: ${address}`);
      } catch (error) {
        this.logger.warn(
          `Failed to unsubscribe from ${address}: ${error.message}`,
        );
      }
    }
    this.walletSubscriptions.clear();

    // 取消 slot 订阅
    if (this.slotSubscriptionId !== null) {
      try {
        await this.connection.removeSlotChangeListener(this.slotSubscriptionId);
      } catch (error) {
        this.logger.warn(`Failed to unsubscribe from slots: ${error.message}`);
      }
      this.slotSubscriptionId = null;
    }

    await this.updateSyncState('disconnected');
  }

  private async connect() {
    try {
      this.logger.log('Connecting and subscribing to wallets...');
      await this.updateSyncState('connecting');

      // 创建新连接
      const rpcUrl =
        this.configService.get<string>('solana.rpcEndpoint') ||
        this.configService.get<string>('SOLANA_RPC_ENDPOINT') ||
        'https://api.devnet.solana.com';

      const wsUrl =
        this.configService.get<string>('solana.wsEndpoint') ||
        this.configService.get<string>('SOLANA_WS_ENDPOINT') ||
        rpcUrl.replace('https://', 'wss://').replace('http://', 'ws://');

      this.connection = new Connection(rpcUrl, {
        wsEndpoint: wsUrl,
        commitment: 'confirmed',
      });

      // 订阅 slot 更新作为心跳
      this.slotSubscriptionId = this.connection.onSlotChange(() => {
        this.lastSlotTime = Date.now();
      });

      // 监控 WebSocket 连接状态
      // @ts-expect-error - accessing internal _rpcWebSocket
      const rpcWebSocket = this.connection._rpcWebSocket;
      if (rpcWebSocket) {
        rpcWebSocket.on('close', () => {
          this.logger.warn('WebSocket connection closed');
          if (this.isRunning && !this.isReconnecting) {
            this.isReconnecting = true;
            this.scheduleReconnect();
          }
        });

        rpcWebSocket.on('error', (error: Error) => {
          this.logger.error(`WebSocket error: ${error.message}`);
        });
      }

      // 加载所有用户的 Turnkey 钱包并订阅
      await this.subscribeToAllWallets();

      this.reconnectAttempts = 0;
      this.isReconnecting = false;
      this.lastSlotTime = Date.now();
      await this.updateSyncState('connected');

      this.logger.log(
        `Successfully connected. Subscribed to ${this.walletSubscriptions.size} wallets.`,
      );
    } catch (error) {
      this.logger.error(`Failed to connect: ${error.message}`);
      this.isReconnecting = false;
      await this.scheduleReconnect();
    }
  }

  private async scheduleReconnect() {
    if (!this.isRunning) return;

    this.reconnectAttempts++;
    const delay = Math.min(
      Math.pow(2, this.reconnectAttempts),
      this.MAX_RECONNECT_DELAY_S,
    );

    this.logger.log(
      `Reconnecting in ${delay} seconds (attempt ${this.reconnectAttempts})...`,
    );

    await this.updateSyncState('reconnecting');

    setTimeout(async () => {
      if (this.isRunning) {
        await this.connect();
      }
    }, delay * 1000);
  }

  // ============== 钱包订阅管理 ==============

  /**
   * 订阅所有现有用户的 Turnkey 钱包
   */
  private async subscribeToAllWallets() {
    const users = await this.prisma.user.findMany({
      where: { turnkeyAddress: { not: null } },
      select: { id: true, turnkeyAddress: true },
    });

    if (users.length === 0) {
      this.logger.log('No users with Turnkey wallets found.');
      return;
    }

    this.logger.log(`Loading ${users.length} wallets for subscription...`);

    // 批量订阅
    for (let i = 0; i < users.length; i += this.SUBSCRIPTION_BATCH_SIZE) {
      const batch = users.slice(i, i + this.SUBSCRIPTION_BATCH_SIZE);
      await Promise.all(
        batch.map((user) =>
          this.subscribeToWallet(user.id, user.turnkeyAddress!),
        ),
      );
      this.logger.debug(
        `Subscribed batch ${Math.floor(i / this.SUBSCRIPTION_BATCH_SIZE) + 1}/${Math.ceil(users.length / this.SUBSCRIPTION_BATCH_SIZE)}`,
      );
    }

    this.logger.log(
      `Successfully subscribed to ${this.walletSubscriptions.size} wallets`,
    );
  }

  /**
   * 订阅单个钱包的 USDC ATA
   */
  async subscribeToWallet(userId: string, address: string): Promise<void> {
    if (this.walletSubscriptions.has(address)) {
      this.logger.debug(`Wallet ${address} already subscribed, skipping`);
      return;
    }

    if (!this.usdcMint) {
      this.logger.warn('USDC mint not configured, cannot subscribe to wallet');
      return;
    }

    try {
      const walletPubkey = new PublicKey(address);
      // 订阅钱包的 USDC ATA 而不是钱包本身
      const ataAddress = getAssociatedTokenAddressSync(
        this.usdcMint,
        walletPubkey,
      );

      const callback: AccountChangeCallback = async (accountInfo, context) => {
        await this.handleAccountChange(userId, address, accountInfo, context);
      };

      const subscriptionId = this.connection.onAccountChange(
        ataAddress,
        callback,
        'confirmed',
      );

      this.walletSubscriptions.set(address, {
        userId,
        subscriptionId,
        ataAddress: ataAddress.toBase58(),
      });
      this.logger.debug(
        `Subscribed to USDC ATA for wallet ${address} (sub ID: ${subscriptionId})`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to subscribe to USDC ATA for wallet ${address}: ${error.message}`,
      );
    }
  }

  /**
   * 取消订阅钱包
   */
  async unsubscribeFromWallet(address: string): Promise<void> {
    const sub = this.walletSubscriptions.get(address);
    if (!sub) {
      return;
    }

    try {
      await this.connection.removeAccountChangeListener(sub.subscriptionId);
      this.walletSubscriptions.delete(address);
      this.logger.debug(`Unsubscribed from wallet ${address}`);
    } catch (error) {
      this.logger.warn(
        `Failed to unsubscribe from ${address}: ${error.message}`,
      );
    }
  }

  /**
   * 处理新钱包创建事件
   */
  private async handleWalletCreated(event: WalletCreatedEvent) {
    if (!this.isRunning) return;

    this.logger.log(
      `New wallet created for user ${event.userId}: ${event.address}`,
    );
    await this.subscribeToWallet(event.userId, event.address);
  }

  // ============== 账户变化处理 ==============

  // 记录每个钱包最后处理的 slot，避免重复处理同一事件
  private lastProcessedSlot: Map<string, number> = new Map();

  /**
   * 处理 USDC ATA 余额变化
   *
   * 注意：accountSubscribe 只能告诉我们余额变了，不能告诉我们交易详情
   * 所以仍需要调用 getSignaturesForAddress，但相比纯轮询：
   * - 无交易时 0 RPC 调用
   * - 有交易时实时响应
   */
  private async handleAccountChange(
    userId: string,
    walletAddress: string,
    _accountInfo: any,
    context: { slot: number },
  ) {
    // 防止同一 slot 的重复通知
    const lastSlot = this.lastProcessedSlot.get(walletAddress) || 0;
    if (context.slot <= lastSlot) {
      this.logger.debug(
        `Skipping duplicate notification for ${walletAddress} at slot ${context.slot} (last: ${lastSlot})`,
      );
      return;
    }
    this.lastProcessedSlot.set(walletAddress, context.slot);

    this.logger.debug(
      `USDC ATA change detected for wallet ${walletAddress} at slot ${context.slot}`,
    );

    if (!this.usdcMint) {
      return;
    }

    try {
      // 获取用户信息
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { publicKey: true },
      });

      if (!user) {
        this.logger.warn(`User ${userId} not found, skipping account change`);
        return;
      }

      // 获取钱包的 USDC ATA 地址
      const walletAta = getAssociatedTokenAddressSync(
        this.usdcMint,
        new PublicKey(walletAddress),
      );

      // 获取 ATA 最近的交易来确定充值/提现
      // 只获取 3 笔，因为一个 slot 通常不会有很多交易
      const signatures = await this.connection.getSignaturesForAddress(
        walletAta,
        { limit: 3 },
      );

      if (signatures.length === 0) {
        return;
      }

      let processedCount = 0;

      for (const sigInfo of signatures) {
        // 跳过失败的交易
        if (sigInfo.err) continue;

        // 检查 Redis 是否已处理
        const isSolved = await this.isSignatureSolved(sigInfo.signature);
        if (isSolved) {
          this.logger.debug(
            `Signature ${sigInfo.signature} already solved, skipping`,
          );
          continue;
        }

        // 检查数据库是否已存在
        const existing = await (
          this.prisma as any
        ).userWalletTransaction.findUnique({
          where: { signature: sigInfo.signature },
        });

        if (existing) {
          // 标记到 Redis 以便后续快速过滤
          await this.markSignatureSolved(sigInfo.signature);
          continue;
        }

        // 解析并处理交易
        const tx = await this.connection.getParsedTransaction(
          sigInfo.signature,
          { maxSupportedTransactionVersion: 0 },
        );

        if (!tx) continue;

        const transfer = this.parseUSDCTransfer(
          tx,
          walletAddress,
          user.publicKey,
        );
        if (!transfer) continue;

        // 写入数据库
        const amountAtomicUnits = transfer.amount.toString();
        const amountUsdcFloat = Number(transfer.amount) / UNITS_PER_USDC;

        await this.prisma.$transaction(async (prismaClient) => {
          // 创建交易记录
          await (prismaClient as any).userWalletTransaction.create({
            data: {
              userId,
              txType: transfer.type,
              status: 'SUCCESS',
              amount: amountAtomicUnits,
              amountUsdc: amountUsdcFloat.toFixed(6),
              fromAddress: transfer.from,
              toAddress: transfer.to,
              walletAddress,
              signature: sigInfo.signature,
              slot: BigInt(tx.slot),
              blockTime: tx.blockTime ? BigInt(tx.blockTime) : null,
            },
          });

          // 更新用户统计
          if (transfer.type === 'DEPOSIT') {
            await prismaClient.$executeRaw`
              UPDATE "user"
              SET wallet_total_deposited = (CAST(wallet_total_deposited AS BIGINT) + ${transfer.amount})::TEXT
              WHERE id = ${userId}
            `;
          } else if (transfer.type === 'WITHDRAW') {
            await prismaClient.$executeRaw`
              UPDATE "user"
              SET wallet_total_withdrawn = (CAST(wallet_total_withdrawn AS BIGINT) + ${transfer.amount})::TEXT
              WHERE id = ${userId}
            `;
          }
        });

        // 标记已处理
        await this.markSignatureSolved(sigInfo.signature);

        processedCount++;
        this.logger.log(
          `Processed ${transfer.type} for ${walletAddress}: ${amountUsdcFloat} USDC (tx: ${sigInfo.signature})`,
        );
      }

      if (processedCount > 0) {
        // 更新同步状态
        const state = await this.prisma.blockSyncState.findFirst({
          where: { type: SyncType.WALLET_STREAM, userId: null },
        });
        if (state) {
          await this.updateSyncState(
            'connected',
            state.totalTxParsed + BigInt(processedCount),
          );
        }
      }

      // 标记此钱包 Stream 已处理到的 slot，Scanner 可以跳过
      await this.markWalletStreamSlot(walletAddress, context.slot);
    } catch (error) {
      this.logger.error(
        `Failed to process USDC ATA change for ${walletAddress}: ${error.message}`,
      );
    }
  }

  /**
   * 记录钱包 Stream 已处理到的 slot
   * Scanner 检查此 slot，跳过已处理的交易
   */
  private async markWalletStreamSlot(
    walletAddress: string,
    slot: number,
  ): Promise<void> {
    if (!this.redisService.isRedisConnected()) {
      return;
    }

    await this.redisService.set(
      `${WALLET_STREAM_SLOT_PREFIX}${walletAddress}`,
      slot.toString(),
      WALLET_STREAM_SLOT_TTL,
    );
  }

  /**
   * 解析 USDC SPL Token 转账
   */
  private parseUSDCTransfer(
    tx: any,
    walletAddress: string,
    userPublicKey: string,
  ): {
    type: 'DEPOSIT' | 'WITHDRAW';
    amount: bigint;
    from: string;
    to: string;
  } | null {
    if (!this.usdcMint) {
      return null;
    }

    // 获取钱包的 USDC ATA 地址
    const walletAta = getAssociatedTokenAddressSync(
      this.usdcMint,
      new PublicKey(walletAddress),
    ).toBase58();

    const userAta = getAssociatedTokenAddressSync(
      this.usdcMint,
      new PublicKey(userPublicKey),
    ).toBase58();

    const instructions = tx.transaction.message.instructions;

    for (const ix of instructions) {
      if ('parsed' in ix && ix.program === 'spl-token') {
        const parsed = ix.parsed;
        if (parsed.type === 'transfer' || parsed.type === 'transferChecked') {
          const { source, destination, amount, tokenAmount } = parsed.info;
          // transferChecked 使用 tokenAmount.amount，transfer 使用 amount
          const transferAmount = tokenAmount?.amount || amount;

          if (destination === walletAta) {
            return {
              type: 'DEPOSIT',
              amount: BigInt(transferAmount),
              from: source,
              to: destination,
            };
          } else if (source === walletAta && destination === userAta) {
            return {
              type: 'WITHDRAW',
              amount: BigInt(transferAmount),
              from: source,
              to: destination,
            };
          }
        }
      }
    }

    // 检查内部指令
    if (tx.meta?.innerInstructions) {
      for (const inner of tx.meta.innerInstructions) {
        for (const ix of inner.instructions) {
          if ('parsed' in ix && (ix as any).program === 'spl-token') {
            const parsed = (ix as any).parsed;
            if (
              parsed.type === 'transfer' ||
              parsed.type === 'transferChecked'
            ) {
              const { source, destination, amount, tokenAmount } = parsed.info;
              const transferAmount = tokenAmount?.amount || amount;

              if (destination === walletAta) {
                return {
                  type: 'DEPOSIT',
                  amount: BigInt(transferAmount),
                  from: source,
                  to: destination,
                };
              } else if (source === walletAta && destination === userAta) {
                return {
                  type: 'WITHDRAW',
                  amount: BigInt(transferAmount),
                  from: source,
                  to: destination,
                };
              }
            }
          }
        }
      }
    }

    return null;
  }

  // ============== Redis 去重 ==============

  private async isSignatureSolved(signature: string): Promise<boolean> {
    if (!this.redisService.isRedisConnected()) {
      return false;
    }

    const cached = await this.redisService.get(
      `${WALLET_SOLVED_SIGNATURE_PREFIX}${signature}`,
    );
    return cached !== null;
  }

  private async markSignatureSolved(signature: string): Promise<void> {
    if (!this.redisService.isRedisConnected()) {
      return;
    }

    await this.redisService.set(
      `${WALLET_SOLVED_SIGNATURE_PREFIX}${signature}`,
      '1',
      WALLET_SOLVED_SIGNATURE_TTL,
    );
  }

  // ============== 健康检查 ==============

  private startHealthCheck() {
    this.healthCheckTimer = setInterval(() => {
      const timeSinceLastSlot = Date.now() - this.lastSlotTime;

      if (timeSinceLastSlot > this.SLOT_TIMEOUT_MS) {
        this.logger.warn(
          `No slot updates received for ${Math.round(timeSinceLastSlot / 1000)}s, connection may be dead. Reconnecting...`,
        );
        this.reconnect();
      }
    }, this.HEALTH_CHECK_INTERVAL_MS);
  }

  private stopHealthCheck() {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
  }

  private async reconnect() {
    if (this.isReconnecting) {
      this.logger.debug('Reconnect already in progress, skipping...');
      return;
    }

    this.isReconnecting = true;

    // 清理现有订阅
    for (const [address, sub] of this.walletSubscriptions) {
      try {
        await this.connection.removeAccountChangeListener(sub.subscriptionId);
      } catch (error) {
        this.logger.warn(
          `Failed to remove listener for ${address}: ${error.message}`,
        );
      }
    }
    this.walletSubscriptions.clear();

    if (this.slotSubscriptionId !== null) {
      try {
        await this.connection.removeSlotChangeListener(this.slotSubscriptionId);
      } catch (error) {
        this.logger.warn(`Failed to remove slot listener: ${error.message}`);
      }
      this.slotSubscriptionId = null;
    }

    await this.scheduleReconnect();
  }

  // ============== 公开 API ==============

  /**
   * 获取 stream 状态
   */
  async getStreamStatus() {
    const state = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.WALLET_STREAM, userId: null },
    });

    const timeSinceLastSlot = Date.now() - this.lastSlotTime;

    return {
      ...state,
      isRunning: this.isRunning,
      subscribedWallets: this.walletSubscriptions.size,
      slotSubscriptionId: this.slotSubscriptionId,
      reconnectAttempts: this.reconnectAttempts,
      lastSlotTime: new Date(this.lastSlotTime),
      timeSinceLastSlotMs: timeSinceLastSlot,
      connectionHealthy: timeSinceLastSlot < this.SLOT_TIMEOUT_MS,
    };
  }
}
