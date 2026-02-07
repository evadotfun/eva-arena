import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
  Connection,
  ParsedTransactionWithMeta,
  PublicKey,
} from '@solana/web3.js';

import { UNITS_PER_USDC } from '../common/constants/usdc';
import { SolanaRpcService } from '../common/service/solana-rpc.service';
import { DatabaseService } from '../database/database.service';
import { RedisService } from '../redis/redis.service';
import {
  WalletTransactionStatus as DtoTransactionStatus,
  WalletTransactionType as DtoTransactionType,
  GetTransactionsQueryDto,
  WalletTransactionDto,
  WalletTransactionListResponseDto,
} from './dto';

// 内部使用的交易类型枚举（与 Prisma 生成的枚举一致）
enum WalletTransactionType {
  DEPOSIT = 'DEPOSIT',
  WITHDRAW = 'WITHDRAW',
}

enum WalletTransactionStatus {
  SUCCESS = 'SUCCESS',
  PENDING = 'PENDING',
  FAILED = 'FAILED',
}

// Redis 缓存 key 前缀，与 wallet-stream 保持一致
const WALLET_SOLVED_SIGNATURE_PREFIX = 'wallet:solved_sig:';
const WALLET_SOLVED_SIGNATURE_TTL = 300; // 5 分钟

// Redis 缓存 key 前缀，用于检查 Stream 已处理到的 slot
// Scanner 跳过 slot >= streamSlot 的交易
const WALLET_STREAM_SLOT_PREFIX = 'wallet:stream_slot:';

// RPC 重试配置
const RPC_RETRY_CONFIG = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 5000,
};

// 回填配置
const BACKFILL_CONFIG = {
  batchSize: 100,
  // 单次回填最大交易数（防止无限循环）
  maxTransactions: 10000,
};

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);
  private usdcMint: PublicKey | null = null;

  constructor(
    private readonly prisma: DatabaseService,
    private readonly solanaRpcService: SolanaRpcService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {
    // Initialize USDC mint
    const usdcMintStr = this.configService.get<string>('usdc.mint');
    if (usdcMintStr) {
      this.usdcMint = new PublicKey(usdcMintStr);
    }
  }

  /**
   * 同步用户钱包的交易记录（通过 userId 查询钱包地址）
   * 用于 API 按需同步场景
   */
  async syncWalletTransactions(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user?.turnkeyAddress) {
      this.logger.warn(`User ${userId} has no Turnkey wallet address`);
      return;
    }

    await this.syncWalletTransactionsForAddress(
      userId,
      user.turnkeyAddress,
      user.publicKey,
    );
  }

  /**
   * 同步用户钱包的交易记录（直接传入钱包地址，避免重复查询）
   *
   * 简化架构：
   * 1. 每次获取最近 100 条交易
   * 2. 通过 DB signature 唯一约束自动去重
   * 3. 不再维护 per-user sync state
   *
   * @param userId 用户 ID
   * @param walletAddress Turnkey 钱包地址
   * @param userPublicKey 用户的 public_key 地址，用于判断真正的提现（只有转到此地址才算提现）
   */
  async syncWalletTransactionsForAddress(
    userId: string,
    walletAddress: string,
    userPublicKey: string,
  ): Promise<void> {
    this.logger.debug(`Syncing wallet transactions for ${walletAddress}`);

    try {
      // 获取 Stream 已处理到的 slot（用于过滤）
      const streamSlot = await this.getWalletStreamSlot(walletAddress);

      const connection = this.solanaRpcService.getConnection();

      // 1. 获取最近 100 条交易签名
      const signatures = await connection.getSignaturesForAddress(
        new PublicKey(walletAddress),
        { limit: 100 },
      );

      if (signatures.length === 0) {
        this.logger.debug(`No transactions for ${walletAddress}`);
        return;
      }

      // 优化：如果 Stream 有进度，过滤掉 Stream 已处理的 slot
      let filteredByStreamSlot = signatures;
      if (streamSlot > 0) {
        filteredByStreamSlot = signatures.filter(
          (sig) => sig.slot < streamSlot,
        );
        const skippedCount = signatures.length - filteredByStreamSlot.length;
        if (skippedCount > 0) {
          this.logger.debug(
            `Skipping ${skippedCount} signatures already covered by Stream (slot >= ${streamSlot})`,
          );
        }
        if (filteredByStreamSlot.length === 0) {
          this.logger.debug(
            `No new transactions for ${walletAddress} (all covered by Stream)`,
          );
          return;
        }
      }

      // 2. 批量检查已存在的签名（Redis + DB 去重）
      // 使用 Stream slot 过滤后的签名
      const signaturesToProcess = filteredByStreamSlot;

      // 2.1 Redis 缓存检查（快速过滤已处理的签名）
      let signaturesAfterRedis = signaturesToProcess.filter((s) => !s.err);
      if (this.redisService.isRedisConnected()) {
        const redisChecks = await Promise.all(
          signaturesAfterRedis.map(async (sig) => {
            const cached = await this.redisService.get(
              `${WALLET_SOLVED_SIGNATURE_PREFIX}${sig.signature}`,
            );
            return { sig, cached: cached !== null };
          }),
        );

        const cachedCount = redisChecks.filter((c) => c.cached).length;
        if (cachedCount > 0) {
          this.logger.debug(
            `Skipping ${cachedCount} signatures already processed (Redis cache)`,
          );
        }

        signaturesAfterRedis = redisChecks
          .filter((c) => !c.cached)
          .map((c) => c.sig);

        if (signaturesAfterRedis.length === 0) {
          this.logger.debug(
            `No new transactions for ${walletAddress} (all cached)`,
          );
          return;
        }
      }

      // 2.2 DB 检查（确保不重复入库）
      const existingTxs = await (
        this.prisma as any
      ).userWalletTransaction.findMany({
        where: {
          signature: { in: signaturesAfterRedis.map((s) => s.signature) },
        },
        select: { signature: true },
      });
      const existingSignatures = new Set(
        existingTxs.map((tx: any) => tx.signature),
      );

      // 过滤出需要处理的新签名
      const newSignatures = signaturesAfterRedis.filter(
        (s) => !existingSignatures.has(s.signature),
      );

      if (newSignatures.length === 0) {
        this.logger.debug(`No new transactions for ${walletAddress}`);
        return;
      }

      this.logger.log(
        `Found ${newSignatures.length} new signatures to process for ${walletAddress}`,
      );

      // 3. 解析交易，收集要写入的数据
      const pendingRecords: Array<{
        userId: string;
        txType: WalletTransactionType;
        status: WalletTransactionStatus;
        amount: string;
        amountUsdc: string;
        fromAddress: string;
        toAddress: string;
        walletAddress: string;
        signature: string;
        slot: bigint;
        blockTime: bigint | null;
      }> = [];

      for (const sigInfo of newSignatures) {
        try {
          const tx = await this.getParsedTransactionWithRetry(
            connection,
            sigInfo.signature,
          );

          if (!tx) continue;

          const record = this.parseTransactionToRecord(
            userId,
            walletAddress,
            userPublicKey,
            sigInfo.signature,
            tx,
          );

          if (record) {
            pendingRecords.push(record);
          }
        } catch (error) {
          this.logger.error(
            `Failed to parse tx ${sigInfo.signature}: ${error.message}`,
          );
        }
      }

      if (pendingRecords.length === 0) {
        this.logger.debug('No valid transfers found');
        return;
      }

      // 4. 计算统计数据
      let depositAmount = BigInt(0);
      let withdrawAmount = BigInt(0);

      for (const record of pendingRecords) {
        if (record.txType === WalletTransactionType.DEPOSIT) {
          depositAmount += BigInt(record.amount);
        } else if (record.txType === WalletTransactionType.WITHDRAW) {
          // 提现记录已经在 parseSOLTransfer 中过滤，只有转到 userPublicKey 的才会被记录
          withdrawAmount += BigInt(record.amount);
        }
      }

      const newDeposits = pendingRecords.filter(
        (r) => r.txType === WalletTransactionType.DEPOSIT,
      ).length;
      const newWithdraws = pendingRecords.filter(
        (r) => r.txType === WalletTransactionType.WITHDRAW,
      ).length;

      // 5. 一次性事务写入所有数据（增加超时时间）
      await this.prisma.$transaction(
        async (tx) => {
          // 批量创建交易记录（使用 createMany 提高性能）
          await (tx as any).userWalletTransaction.createMany({
            data: pendingRecords,
            skipDuplicates: true, // 跳过重复的 signature
          });

          // 更新用户的充提统计
          if (depositAmount > 0 || withdrawAmount > 0) {
            await tx.$executeRaw`
              UPDATE "user"
              SET 
                wallet_total_deposited = (CAST(wallet_total_deposited AS BIGINT) + ${depositAmount})::TEXT,
                wallet_total_withdrawn = (CAST(wallet_total_withdrawn AS BIGINT) + ${withdrawAmount})::TEXT
              WHERE id = ${userId}
            `;
          }
        },
        {
          timeout: 60000,
        },
      );

      // 6. 标记已处理的签名到 Redis（供 Stream 去重）
      if (this.redisService.isRedisConnected()) {
        await Promise.all(
          pendingRecords.map((record) =>
            this.redisService.set(
              `${WALLET_SOLVED_SIGNATURE_PREFIX}${record.signature}`,
              '1',
              WALLET_SOLVED_SIGNATURE_TTL,
            ),
          ),
        );
      }

      this.logger.log(
        `Sync complete for ${walletAddress}: ${newDeposits} deposits, ${newWithdraws} withdraws`,
      );
    } catch (error) {
      this.logger.error(`Failed to sync wallet transactions: ${error.message}`);
      throw error;
    }
  }

  /**
   * 历史回填：从指定 slot 开始同步所有历史交易
   *
   * @param userId 用户 ID
   * @param walletAddress 钱包地址
   * @param userPublicKey 用户的 public_key 地址，用于判断真正的提现
   * @param fromSlot 起始 slot（只同步 >= fromSlot 的交易）
   * @returns 同步结果统计
   */
  async backfillFromSlot(
    userId: string,
    walletAddress: string,
    userPublicKey: string,
    fromSlot: number,
  ): Promise<{ totalProcessed: number; deposits: number; withdraws: number }> {
    this.logger.log(
      `Starting backfill for ${walletAddress} from slot ${fromSlot}`,
    );

    const connection = this.solanaRpcService.getConnection();
    let beforeSignature: string | undefined;
    let totalProcessed = 0;
    let totalDeposits = 0;
    let totalWithdraws = 0;
    let pageCount = 0;

    while (true) {
      pageCount++;

      // 获取一批签名
      const options: { limit: number; before?: string } = {
        limit: BACKFILL_CONFIG.batchSize,
      };
      if (beforeSignature) {
        options.before = beforeSignature;
      }

      const signatures = await connection.getSignaturesForAddress(
        new PublicKey(walletAddress),
        options,
      );

      if (signatures.length === 0) {
        this.logger.log(`Backfill: Reached end of transaction history`);
        break;
      }

      // 过滤出 slot >= fromSlot 且成功的交易
      const validSignatures = signatures.filter(
        (s) => s.slot >= fromSlot && !s.err,
      );

      this.logger.log(
        `Backfill page ${pageCount}: ${signatures.length} signatures, ${validSignatures.length} valid (slots ${signatures[signatures.length - 1].slot} - ${signatures[0].slot})`,
      );

      if (validSignatures.length > 0) {
        // 处理这批交易
        const result = await this.processSignaturesBatch(
          userId,
          walletAddress,
          userPublicKey,
          validSignatures,
        );
        totalProcessed += result.processed;
        totalDeposits += result.deposits;
        totalWithdraws += result.withdraws;
      }

      // 检查是否已经到达 fromSlot 之前
      const oldestSlot = signatures[signatures.length - 1].slot;
      if (oldestSlot < fromSlot) {
        this.logger.log(
          `Backfill: Reached slot ${oldestSlot} < fromSlot ${fromSlot}, stopping`,
        );
        break;
      }

      // 检查是否达到最大交易数限制
      if (totalProcessed >= BACKFILL_CONFIG.maxTransactions) {
        this.logger.warn(
          `Backfill: Reached max transactions limit (${BACKFILL_CONFIG.maxTransactions})`,
        );
        break;
      }

      // 设置下一页的起点
      beforeSignature = signatures[signatures.length - 1].signature;

      // 如果这批不满，说明已经到末尾
      if (signatures.length < BACKFILL_CONFIG.batchSize) {
        break;
      }
    }

    this.logger.log(
      `Backfill complete for ${walletAddress}: ${totalProcessed} transactions (${totalDeposits} deposits, ${totalWithdraws} withdraws)`,
    );

    return {
      totalProcessed,
      deposits: totalDeposits,
      withdraws: totalWithdraws,
    };
  }

  /**
   * 批量处理签名（用于回填）
   *
   * @param userId 用户 ID
   * @param walletAddress Turnkey 钱包地址
   * @param userPublicKey 用户的 public_key 地址，用于判断真正的提现
   * @param signatures 要处理的签名列表
   */
  private async processSignaturesBatch(
    userId: string,
    walletAddress: string,
    userPublicKey: string,
    signatures: Array<{ signature: string; slot: number; err: any }>,
  ): Promise<{ processed: number; deposits: number; withdraws: number }> {
    const connection = this.solanaRpcService.getConnection();

    // 批量检查已存在的签名
    const signatureList = signatures.map((s) => s.signature);
    const existingTxs = await (
      this.prisma as any
    ).userWalletTransaction.findMany({
      where: { signature: { in: signatureList } },
      select: { signature: true },
    });
    const existingSignatures = new Set(
      existingTxs.map((tx: any) => tx.signature),
    );

    // 过滤出新签名
    const newSignatures = signatures.filter(
      (s) => !existingSignatures.has(s.signature),
    );

    if (newSignatures.length === 0) {
      return { processed: 0, deposits: 0, withdraws: 0 };
    }

    // 解析交易
    const pendingRecords: Array<{
      userId: string;
      txType: WalletTransactionType;
      status: WalletTransactionStatus;
      amount: string;
      amountUsdc: string;
      fromAddress: string;
      toAddress: string;
      walletAddress: string;
      signature: string;
      slot: bigint;
      blockTime: bigint | null;
    }> = [];

    for (const sigInfo of newSignatures) {
      try {
        const tx = await this.getParsedTransactionWithRetry(
          connection,
          sigInfo.signature,
        );

        if (!tx) continue;

        const record = this.parseTransactionToRecord(
          userId,
          walletAddress,
          userPublicKey,
          sigInfo.signature,
          tx,
        );

        if (record) {
          pendingRecords.push(record);
        }
      } catch (error) {
        this.logger.error(
          `Failed to parse tx ${sigInfo.signature}: ${error.message}`,
        );
      }
    }

    if (pendingRecords.length === 0) {
      return { processed: 0, deposits: 0, withdraws: 0 };
    }

    // 计算统计
    let depositAmount = BigInt(0);
    let withdrawAmount = BigInt(0);

    for (const record of pendingRecords) {
      if (record.txType === WalletTransactionType.DEPOSIT) {
        depositAmount += BigInt(record.amount);
      } else if (record.txType === WalletTransactionType.WITHDRAW) {
        // 提现记录已经在 parseSOLTransfer 中过滤，只有转到 userPublicKey 的才会被记录
        withdrawAmount += BigInt(record.amount);
      }
    }

    const deposits = pendingRecords.filter(
      (r) => r.txType === WalletTransactionType.DEPOSIT,
    ).length;
    const withdraws = pendingRecords.filter(
      (r) => r.txType === WalletTransactionType.WITHDRAW,
    ).length;

    // 事务写入（增加超时时间）
    await this.prisma.$transaction(
      async (tx) => {
        // 批量创建（使用 createMany 提高性能）
        await (tx as any).userWalletTransaction.createMany({
          data: pendingRecords,
          skipDuplicates: true,
        });

        if (depositAmount > 0 || withdrawAmount > 0) {
          await tx.$executeRaw`
            UPDATE "user"
            SET 
              wallet_total_deposited = (CAST(wallet_total_deposited AS BIGINT) + ${depositAmount})::TEXT,
              wallet_total_withdrawn = (CAST(wallet_total_withdrawn AS BIGINT) + ${withdrawAmount})::TEXT
            WHERE id = ${userId}
          `;
        }
      },
      {
        timeout: 30000, // 30 秒超时
      },
    );

    return { processed: pendingRecords.length, deposits, withdraws };
  }

  /**
   * 带重试的获取已解析交易
   */
  private async getParsedTransactionWithRetry(
    connection: Connection,
    signature: string,
  ): Promise<ParsedTransactionWithMeta | null> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < RPC_RETRY_CONFIG.maxRetries; attempt++) {
      try {
        return await connection.getParsedTransaction(signature, {
          maxSupportedTransactionVersion: 0,
        });
      } catch (error) {
        lastError = error;
        const delay = Math.min(
          RPC_RETRY_CONFIG.baseDelayMs * Math.pow(2, attempt),
          RPC_RETRY_CONFIG.maxDelayMs,
        );
        this.logger.warn(
          `RPC error for ${signature}, retry ${attempt + 1}/${RPC_RETRY_CONFIG.maxRetries} after ${delay}ms`,
        );
        await this.delay(delay);
      }
    }

    throw lastError;
  }

  /**
   * 延迟工具函数
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 解析交易为记录数据（纯函数，不写 DB）
   *
   * @param userId 用户 ID
   * @param walletAddress Turnkey 钱包地址
   * @param userPublicKey 用户的 public_key 地址，用于判断真正的提现
   * @param signature 交易签名
   * @param tx 解析后的交易
   */
  private parseTransactionToRecord(
    userId: string,
    walletAddress: string,
    userPublicKey: string,
    signature: string,
    tx: ParsedTransactionWithMeta,
  ): {
    userId: string;
    txType: WalletTransactionType;
    status: WalletTransactionStatus;
    amount: string;
    amountUsdc: string;
    fromAddress: string;
    toAddress: string;
    walletAddress: string;
    signature: string;
    slot: bigint;
    blockTime: bigint | null;
  } | null {
    // 解析 USDC SPL Token 转账
    const transfer = this.parseUSDCTransfer(tx, walletAddress, userPublicKey);
    if (!transfer) return null;

    const amountAtomicUnits = transfer.amount.toString();
    const amountUsdcFloat = Number(transfer.amount) / UNITS_PER_USDC;

    return {
      userId,
      txType: transfer.type,
      status: WalletTransactionStatus.SUCCESS,
      amount: amountAtomicUnits,
      amountUsdc: amountUsdcFloat.toFixed(6),
      fromAddress: transfer.from,
      toAddress: transfer.to,
      walletAddress,
      signature,
      slot: BigInt(tx.slot),
      blockTime: tx.blockTime ? BigInt(tx.blockTime) : null,
    };
  }

  /**
   * 解析交易中的 USDC SPL Token 转账
   *
   * @param tx 解析后的交易
   * @param walletAddress Turnkey 钱包地址
   * @param userPublicKey 用户的 public_key 地址，只有转到此地址才算提现
   */
  private parseUSDCTransfer(
    tx: ParsedTransactionWithMeta,
    walletAddress: string,
    userPublicKey: string,
  ): {
    type: WalletTransactionType;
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
      // 检查是否是 SPL Token 的 transfer 或 transferChecked 指令
      if ('parsed' in ix && ix.program === 'spl-token') {
        const parsed = ix.parsed;
        if (parsed.type === 'transfer' || parsed.type === 'transferChecked') {
          const { source, destination, amount, tokenAmount } = parsed.info;
          // transferChecked 使用 tokenAmount.amount，transfer 使用 amount
          const transferAmount = tokenAmount?.amount || amount;

          // 判断是充值还是提现（通过 ATA 地址匹配）
          if (destination === walletAta) {
            // 充值：转入 turnkey 钱包的 USDC ATA
            return {
              type: WalletTransactionType.DEPOSIT,
              amount: BigInt(transferAmount),
              from: source,
              to: destination,
            };
          } else if (source === walletAta && destination === userAta) {
            // 提现：必须从 turnkey 钱包转到用户的 USDC ATA 才算真正的提现
            return {
              type: WalletTransactionType.WITHDRAW,
              amount: BigInt(transferAmount),
              from: source,
              to: destination,
            };
          }
        }
      }
    }

    // 也检查内部指令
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
                // 充值：转入 turnkey 钱包的 USDC ATA
                return {
                  type: WalletTransactionType.DEPOSIT,
                  amount: BigInt(transferAmount),
                  from: source,
                  to: destination,
                };
              } else if (source === walletAta && destination === userAta) {
                // 提现：必须从 turnkey 钱包转到用户的 USDC ATA 才算真正的提现
                return {
                  type: WalletTransactionType.WITHDRAW,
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

  /**
   * 获取用户钱包交易列表
   */
  async getTransactions(
    userId: string,
    query: GetTransactionsQueryDto,
  ): Promise<WalletTransactionListResponseDto> {
    // 先同步最新交易
    await this.syncWalletTransactions(userId);

    const { type, page = 1, limit = 20 } = query;

    const where: any = { userId };
    if (type) {
      where.txType = type;
    }

    const [transactions, total] = await Promise.all([
      (this.prisma as any).userWalletTransaction.findMany({
        where,
        orderBy: { blockTime: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      (this.prisma as any).userWalletTransaction.count({ where }),
    ]);

    return {
      transactions: transactions.map((tx: any) => this.formatTransaction(tx)),
      totalRecords: total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * 格式化交易记录为 DTO
   */
  private formatTransaction(tx: any): WalletTransactionDto {
    return {
      type: tx.txType as DtoTransactionType,
      signature: tx.signature,
      timeAgo: this.formatTimeAgo(tx.blockTime ? Number(tx.blockTime) : null),
      timestamp: tx.blockTime ? Number(tx.blockTime) : 0,
      amount: tx.amountUsdc,
      status: tx.status as DtoTransactionStatus,
    };
  }

  /**
   * 格式化时间为相对时间
   */
  private formatTimeAgo(timestamp: number | null): string {
    if (!timestamp) return 'Unknown';

    const now = Math.floor(Date.now() / 1000);
    const diff = now - timestamp;

    if (diff < 60) return `${diff}s ago`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  // ============== Stream 协调优化 ==============

  /**
   * 获取 Stream 已处理到的 slot
   * Scanner 使用此 slot 过滤已处理的交易
   *
   * @returns slot 号，如果没有记录返回 0
   */
  private async getWalletStreamSlot(walletAddress: string): Promise<number> {
    if (!this.redisService.isRedisConnected()) {
      return 0;
    }

    const slotStr = await this.redisService.get(
      `${WALLET_STREAM_SLOT_PREFIX}${walletAddress}`,
    );

    return slotStr ? parseInt(slotStr, 10) : 0;
  }
}
