import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { DatabaseService } from '../database/database.service';
import { RedisService } from '../redis/redis.service';
import { WalletService } from './wallet.service';

// Redis 缓存 key 前缀，与 wallet-stream 保持一致
const WALLET_SOLVED_SIGNATURE_PREFIX = 'wallet:solved_sig:';
const WALLET_SOLVED_SIGNATURE_TTL = 300; // 5 分钟

// 并行处理配置
const SYNC_CONFIG = {
  concurrency: 5,
  defaultIntervalMs: 5000,
};

/**
 * 钱包同步服务
 * 后台 Worker 服务，自动同步所有用户的 Turnkey 钱包交易记录
 *
 * 架构：
 * - 并行处理用户（控制并发数）
 * - 依赖 DB signature 唯一约束去重
 * - 无 per-user sync state
 */
@Injectable()
export class WalletSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WalletSyncService.name);
  private isRunning = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: DatabaseService,
    private readonly walletService: WalletService,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit() {
    // 只在 Worker 模式下启动同步循环
    const isWorkerProcess =
      this.configService.get<string>('SERVICE_TYPE') === 'worker';

    if (isWorkerProcess) {
      this.logger.log(
        'Starting wallet sync service (Scanner mode - backup for Stream)...',
      );

      // 初始化同步配置并检查是否需要回填
      await this.initializeAndCheckBackfill();

      this.startSyncLoop();
    } else {
      this.logger.log(
        'Wallet sync service disabled (SERVICE_TYPE is not worker)',
      );
    }
  }

  /**
   * 初始化同步配置并检查是否需要回填
   * 从 block_sync_state 表读取配置
   */
  private async initializeAndCheckBackfill(): Promise<void> {
    // 获取或创建全局 WALLET_SYNC 配置记录
    let config = await (this.prisma as any).blockSyncState.findFirst({
      where: {
        type: 'WALLET_SYNC',
        userId: null,
      },
    });

    if (!config) {
      // 创建默认配置记录
      config = await (this.prisma as any).blockSyncState.create({
        data: {
          type: 'WALLET_SYNC',
          userId: null,
          lastSyncedSlot: BigInt(0),
          syncStatus: 'idle',
          totalTxParsed: BigInt(0),
          backfillFromSlot: null,
          backfillCompleted: false,
        },
      });
      this.logger.log('Created wallet sync config record');
    }

    // 检查是否需要执行回填
    if (config.backfillFromSlot && !config.backfillCompleted) {
      const fromSlot = Number(config.backfillFromSlot);
      this.logger.log(
        `Backfill enabled from DB: will sync from slot ${fromSlot}`,
      );

      // 异步执行回填，不阻塞启动
      this.executeBackfillWithTracking(config.id, fromSlot).catch((err) => {
        this.logger.error(`Backfill failed: ${err.message}`);
      });
    } else if (config.backfillCompleted) {
      this.logger.log(
        `Backfill already completed at ${config.backfillCompletedAt}`,
      );
    }
  }

  /**
   * 执行回填并更新状态
   */
  private async executeBackfillWithTracking(
    configId: number,
    fromSlot: number,
  ): Promise<void> {
    try {
      // 更新状态为 syncing
      await (this.prisma as any).blockSyncState.update({
        where: { id: configId },
        data: { syncStatus: 'backfilling' },
      });

      await this.performBackfillAll(fromSlot);

      // 标记回填完成
      await (this.prisma as any).blockSyncState.update({
        where: { id: configId },
        data: {
          backfillCompleted: true,
          backfillCompletedAt: new Date(),
          syncStatus: 'idle',
        },
      });

      this.logger.log('Backfill completed and marked in database');
    } catch (error) {
      // 记录错误
      await (this.prisma as any).blockSyncState.update({
        where: { id: configId },
        data: {
          syncStatus: 'error',
          errorMessage: error.message,
        },
      });
      throw error;
    }
  }

  async onModuleDestroy() {
    this.logger.log('Stopping wallet sync service...');
    this.stopSyncLoop();
  }

  /**
   * 启动同步循环
   */
  private startSyncLoop() {
    this.isRunning = true;
    this.runSyncLoop();
  }

  /**
   * 停止同步循环
   */
  stopSyncLoop() {
    this.isRunning = false;
    this.logger.log('Wallet sync loop stopped');
  }

  /**
   * 同步循环主体
   */
  private async runSyncLoop() {
    const syncInterval =
      this.configService.get<number>('WALLET_SYNC_INTERVAL_MS') ||
      SYNC_CONFIG.defaultIntervalMs;

    this.logger.log(
      `Wallet sync loop started. Interval: ${syncInterval}ms, Concurrency: ${SYNC_CONFIG.concurrency}`,
    );

    while (this.isRunning) {
      try {
        await this.performSync();
      } catch (error) {
        this.logger.error(`Wallet sync failed: ${error.message}`);
      }
      await this.delay(syncInterval);
    }
  }

  /**
   * 执行一轮同步：并行处理所有用户（控制并发数）
   */
  private async performSync(): Promise<void> {
    // 获取所有有 Turnkey 钱包地址的用户
    const users = await this.prisma.user.findMany({
      where: {
        turnkeyAddress: {
          not: null,
        },
      },
      select: {
        id: true,
        turnkeyAddress: true,
        publicKey: true,
      },
    });

    if (users.length === 0) {
      return;
    }

    this.logger.debug(`Syncing wallets for ${users.length} users`);

    // 并行处理，控制并发数
    const results = await this.processWithConcurrency(
      users,
      async (user) => {
        try {
          await this.walletService.syncWalletTransactionsForAddress(
            user.id,
            user.turnkeyAddress!,
            user.publicKey,
          );
          return { success: true };
        } catch (error) {
          this.logger.warn(
            `Failed to sync wallet for user ${user.id}: ${error.message}`,
          );
          return { success: false };
        }
      },
      SYNC_CONFIG.concurrency,
    );

    const syncedCount = results.filter((r) => r.success).length;
    const errorCount = results.filter((r) => !r.success).length;

    if (syncedCount > 0 || errorCount > 0) {
      this.logger.log(
        `Wallet sync round complete: ${syncedCount} success, ${errorCount} failed`,
      );
    }
  }

  /**
   * 对所有用户执行历史回填
   */
  async performBackfillAll(fromSlot: number): Promise<void> {
    this.logger.log(`Starting backfill for all users from slot ${fromSlot}`);

    const users = await this.prisma.user.findMany({
      where: {
        turnkeyAddress: {
          not: null,
        },
      },
      select: {
        id: true,
        turnkeyAddress: true,
        publicKey: true,
      },
    });

    if (users.length === 0) {
      this.logger.log('No users with Turnkey wallet found for backfill');
      return;
    }

    this.logger.log(`Backfilling ${users.length} users...`);

    let totalProcessed = 0;
    let totalDeposits = 0;
    let totalWithdraws = 0;

    // 顺序处理每个用户的回填（避免 RPC 过载）
    for (const user of users) {
      try {
        const result = await this.walletService.backfillFromSlot(
          user.id,
          user.turnkeyAddress!,
          user.publicKey,
          fromSlot,
        );
        totalProcessed += result.totalProcessed;
        totalDeposits += result.deposits;
        totalWithdraws += result.withdraws;
      } catch (error) {
        this.logger.error(
          `Backfill failed for user ${user.id}: ${error.message}`,
        );
      }
    }

    this.logger.log(
      `Backfill complete for all users: ${totalProcessed} transactions (${totalDeposits} deposits, ${totalWithdraws} withdraws)`,
    );
  }

  /**
   * 对单个用户执行历史回填（可通过 API 手动触发）
   */
  async backfillUser(
    userId: string,
    fromSlot: number,
  ): Promise<{ totalProcessed: number; deposits: number; withdraws: number }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { turnkeyAddress: true, publicKey: true },
    });

    if (!user?.turnkeyAddress) {
      throw new Error('User does not have a Turnkey wallet');
    }

    return this.walletService.backfillFromSlot(
      userId,
      user.turnkeyAddress,
      user.publicKey,
      fromSlot,
    );
  }

  /**
   * 设置回填配置（用于管理后台或 CLI）
   * @param fromSlot 回填起始 slot，传 null 清除配置
   * @param resetCompleted 是否重置完成状态（允许重新回填）
   */
  async setBackfillConfig(
    fromSlot: number | null,
    resetCompleted = false,
  ): Promise<void> {
    const config = await (this.prisma as any).blockSyncState.findFirst({
      where: {
        type: 'WALLET_SYNC',
        userId: null,
      },
    });

    const data: any = {
      backfillFromSlot: fromSlot ? BigInt(fromSlot) : null,
    };

    if (resetCompleted) {
      data.backfillCompleted = false;
      data.backfillCompletedAt = null;
    }

    if (config) {
      await (this.prisma as any).blockSyncState.update({
        where: { id: config.id },
        data,
      });
    } else {
      await (this.prisma as any).blockSyncState.create({
        data: {
          type: 'WALLET_SYNC',
          userId: null,
          lastSyncedSlot: BigInt(0),
          syncStatus: 'idle',
          totalTxParsed: BigInt(0),
          ...data,
        },
      });
    }

    this.logger.log(
      `Backfill config updated: fromSlot=${fromSlot}, resetCompleted=${resetCompleted}`,
    );
  }

  /**
   * 获取回填配置状态
   */
  async getBackfillStatus(): Promise<{
    backfillFromSlot: number | null;
    backfillCompleted: boolean;
    backfillCompletedAt: Date | null;
    syncStatus: string;
    errorMessage: string | null;
  }> {
    const config = await (this.prisma as any).blockSyncState.findFirst({
      where: {
        type: 'WALLET_SYNC',
        userId: null,
      },
    });

    if (!config) {
      return {
        backfillFromSlot: null,
        backfillCompleted: false,
        backfillCompletedAt: null,
        syncStatus: 'not_initialized',
        errorMessage: null,
      };
    }

    return {
      backfillFromSlot: config.backfillFromSlot
        ? Number(config.backfillFromSlot)
        : null,
      backfillCompleted: config.backfillCompleted,
      backfillCompletedAt: config.backfillCompletedAt,
      syncStatus: config.syncStatus,
      errorMessage: config.errorMessage,
    };
  }

  /**
   * 带并发控制的批量处理
   * 简单实现：将数组分块，每块内并行执行
   */
  private async processWithConcurrency<T, R>(
    items: T[],
    fn: (item: T) => Promise<R>,
    concurrency: number,
  ): Promise<R[]> {
    const results: R[] = [];

    // 分块处理
    for (let i = 0; i < items.length; i += concurrency) {
      const chunk = items.slice(i, i + concurrency);
      const chunkResults = await Promise.all(chunk.map(fn));
      results.push(...chunkResults);
    }

    return results;
  }

  /**
   * 延迟工具函数
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ============== Redis 去重方法（供 WalletService 使用）==============

  /**
   * 检查签名是否已被处理（Stream 或之前的 Scanner 已处理）
   */
  async isSignatureSolved(signature: string): Promise<boolean> {
    if (!this.redisService.isRedisConnected()) {
      return false;
    }

    const cached = await this.redisService.get(
      `${WALLET_SOLVED_SIGNATURE_PREFIX}${signature}`,
    );
    return cached !== null;
  }

  /**
   * 标记签名已处理
   */
  async markSignatureSolved(signature: string): Promise<void> {
    if (!this.redisService.isRedisConnected()) {
      return;
    }

    await this.redisService.set(
      `${WALLET_SOLVED_SIGNATURE_PREFIX}${signature}`,
      '1',
      WALLET_SOLVED_SIGNATURE_TTL,
    );
  }

  /**
   * 获取 RedisService（供 WalletService 使用）
   */
  getRedisService(): RedisService {
    return this.redisService;
  }
}
