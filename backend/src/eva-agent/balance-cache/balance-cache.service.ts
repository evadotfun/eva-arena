import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { AccountInfo, Connection, PublicKey } from '@solana/web3.js';

/**
 * 余额缓存条目
 */
interface BalanceCacheEntry {
  /** USDC 余额（atomic units, 6 decimals） */
  balance: number;
  /** 更新时间戳 */
  timestamp: number;
}

/**
 * 订阅批次信息
 */
interface SubscriptionBatch {
  /** 订阅 ID 列表 */
  subscriptionIds: number[];
  /** 订阅的地址列表 */
  addresses: string[];
}

/**
 * USDC 余额缓存服务
 *
 * 通过 WebSocket 订阅 USDC Token 账户变化，实时更新余额缓存，减少 RPC 调用。
 *
 * 特性：
 * - WebSocket 订阅 USDC Token 账户变化（分批订阅，每批 50 个）
 * - 本地内存缓存（毫秒级读取）
 * - 定期批量刷新兜底（每 30 秒）
 * - 分批批量查询（每批 100 个账户）
 * - 自动重连和错误处理
 */
@Injectable()
export class BalanceCacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BalanceCacheService.name);
  private connection: Connection;
  private usdcMint: PublicKey | null = null;

  // USDC 余额缓存（内存）- key 是钱包地址，value 是 USDC Token 账户余额
  private balanceCache: Map<string, BalanceCacheEntry> = new Map();

  // WebSocket 订阅管理 - 订阅的是 USDC Token 账户（ATA）
  private subscriptionBatches: SubscriptionBatch[] = [];
  private subscribedAddresses: Set<string> = new Set(); // 钱包地址
  private ataToWallet: Map<string, string> = new Map(); // ATA 地址 -> 钱包地址映射

  // 配置常量
  private readonly WS_BATCH_SIZE = 50; // 每批订阅 50 个账户
  private readonly RPC_BATCH_SIZE = 100; // 每批查询 100 个账户
  private readonly REFRESH_INTERVAL_MS = 30000; // 30 秒刷新一次
  private readonly CACHE_MAX_AGE_MS = 60000; // 缓存最大有效期 60 秒

  // 定时器
  private refreshTimer: NodeJS.Timeout | null = null;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const rpcUrl =
      this.configService.get<string>('solana.rpcEndpoint') ||
      this.configService.get<string>('RPC_URL') ||
      'https://api.devnet.solana.com';

    // WebSocket URL
    const wsUrl =
      this.configService.get<string>('solana.wsEndpoint') ||
      rpcUrl.replace('https://', 'wss://').replace('http://', 'ws://');

    this.connection = new Connection(rpcUrl, {
      wsEndpoint: wsUrl,
      commitment: 'confirmed',
    });

    // 初始化 USDC mint
    const usdcMintStr = this.configService.get<string>('usdc.mint');
    if (usdcMintStr) {
      this.usdcMint = new PublicKey(usdcMintStr);
      this.logger.log(`USDC Mint: ${usdcMintStr}`);
    } else {
      this.logger.warn('USDC mint not configured, balance cache will not work');
    }

    this.logger.log('BalanceCacheService initialized (USDC mode)');
    this.logger.log(`RPC: ${rpcUrl}`);
    this.logger.log(`WebSocket: ${wsUrl}`);

    // 启动定期刷新
    this.startRefreshTimer();
  }

  async onModuleDestroy() {
    this.logger.log('Shutting down BalanceCacheService...');

    // 停止定时器
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }

    // 取消所有订阅
    await this.unsubscribeAll();
  }

  /**
   * 注册需要监控的钱包地址列表
   * 会自动订阅 WebSocket 并初始化缓存
   *
   * @param addresses 钱包地址列表（base58 字符串）
   */
  async registerWallets(addresses: string[]): Promise<void> {
    if (addresses.length === 0) return;

    // 过滤出新地址
    const newAddresses = addresses.filter(
      (addr) => !this.subscribedAddresses.has(addr),
    );
    if (newAddresses.length === 0) {
      this.logger.debug('No new addresses to register');
      return;
    }

    this.logger.log(
      `Registering ${newAddresses.length} wallets for balance monitoring`,
    );

    // 1. 先批量查询初始余额
    await this.batchFetchBalances(newAddresses);

    // 2. 分批订阅 WebSocket
    await this.batchSubscribe(newAddresses);
  }

  /**
   * 取消注册钱包（停止监控）
   *
   * @param addresses 要取消的钱包地址列表
   */
  async unregisterWallets(addresses: string[]): Promise<void> {
    for (const address of addresses) {
      this.subscribedAddresses.delete(address);
      this.balanceCache.delete(address);
    }
    // 注意：这里不立即取消订阅，等下次 refresh 时会自动清理
    this.logger.log(`Unregistered ${addresses.length} wallets`);
  }

  /**
   * 获取钱包 USDC 余额（优先从缓存读取）
   *
   * @param address 钱包地址（base58 字符串）
   * @returns USDC 余额（atomic units），如果缓存不存在则返回 null
   */
  getCachedBalance(address: string): number | null {
    const entry = this.balanceCache.get(address);
    if (!entry) {
      return null;
    }

    const age = Date.now() - entry.timestamp;
    if (age > this.CACHE_MAX_AGE_MS) {
      // 缓存过期，返回 null 触发 fallback
      this.logger.debug(`Balance cache expired for ${address} (age: ${age}ms)`);
      return null;
    }

    return entry.balance;
  }

  /**
   * 获取钱包 USDC 余额（带 fallback）
   * 优先从缓存读取，缓存不存在或过期时调用 RPC
   *
   * @param address 钱包地址（base58 字符串）
   * @returns USDC 余额（atomic units, 6 decimals）
   */
  async getBalance(address: string): Promise<number> {
    // 1. 尝试从缓存读取
    const cached = this.getCachedBalance(address);
    if (cached !== null) {
      return cached;
    }

    // 2. Fallback: 调用 RPC
    if (!this.usdcMint) {
      this.logger.warn('USDC mint not configured');
      return 0;
    }

    try {
      const walletPubkey = new PublicKey(address);
      const ataAddress = getAssociatedTokenAddressSync(
        this.usdcMint,
        walletPubkey,
      );

      const accountInfo = await this.connection.getAccountInfo(ataAddress);
      let balance = 0;
      if (accountInfo?.data && accountInfo.data.length >= 72) {
        const dataView = new DataView(
          accountInfo.data.buffer,
          accountInfo.data.byteOffset,
          accountInfo.data.byteLength,
        );
        balance = Number(dataView.getBigUint64(64, true));
      }

      this.updateCache(address, balance);
      return balance;
    } catch (error) {
      this.logger.error(
        `Failed to fetch USDC balance for ${address}: ${error.message}`,
      );
      throw error;
    }
  }

  /**
   * 批量获取余额（优先从缓存读取）
   *
   * @param addresses 钱包地址列表
   * @returns Map<地址, 余额>
   */
  async getBalances(addresses: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    const missedAddresses: string[] = [];

    // 1. 从缓存读取
    for (const address of addresses) {
      const cached = this.getCachedBalance(address);
      if (cached !== null) {
        result.set(address, cached);
      } else {
        missedAddresses.push(address);
      }
    }

    // 2. 批量查询缓存未命中的地址
    if (missedAddresses.length > 0) {
      await this.batchFetchBalances(missedAddresses);
      for (const address of missedAddresses) {
        const cached = this.getCachedBalance(address);
        if (cached !== null) {
          result.set(address, cached);
        }
      }
    }

    return result;
  }

  // ========== 私有方法 ==========

  /**
   * 更新缓存
   */
  private updateCache(address: string, balance: number): void {
    this.balanceCache.set(address, {
      balance,
      timestamp: Date.now(),
    });
  }

  /**
   * 分批批量查询 USDC 余额
   * 每批最多 100 个账户
   */
  private async batchFetchBalances(addresses: string[]): Promise<void> {
    if (!this.usdcMint) {
      this.logger.warn('USDC mint not configured, skipping balance fetch');
      return;
    }

    const startTime = Date.now();
    let fetchedCount = 0;

    for (let i = 0; i < addresses.length; i += this.RPC_BATCH_SIZE) {
      const batch = addresses.slice(i, i + this.RPC_BATCH_SIZE);
      // 获取每个钱包的 USDC ATA 地址
      const ataKeys = batch.map((addr) => {
        const walletPubkey = new PublicKey(addr);
        return getAssociatedTokenAddressSync(this.usdcMint!, walletPubkey);
      });

      try {
        const accounts = await this.connection.getMultipleAccountsInfo(ataKeys);

        accounts.forEach((account, index) => {
          const walletAddress = batch[index];
          // 解析 SPL Token 账户余额
          // Token 账户结构: 前 64 字节包含 mint 和 owner，字节 64-72 是 amount (u64 LE)
          let balance = 0;
          if (account?.data && account.data.length >= 72) {
            const dataView = new DataView(
              account.data.buffer,
              account.data.byteOffset,
              account.data.byteLength,
            );
            // amount 在 offset 64，是 u64 little-endian
            balance = Number(dataView.getBigUint64(64, true));
          }
          this.updateCache(walletAddress, balance);
          fetchedCount++;
        });
      } catch (error) {
        this.logger.error(
          `Failed to batch fetch USDC balances (batch ${Math.floor(i / this.RPC_BATCH_SIZE) + 1}): ${error.message}`,
        );
      }

      // 批次间延迟，避免 rate limit
      if (i + this.RPC_BATCH_SIZE < addresses.length) {
        await this.delay(100);
      }
    }

    this.logger.debug(
      `Batch fetched ${fetchedCount} USDC balances in ${Date.now() - startTime}ms`,
    );
  }

  /**
   * 分批订阅 WebSocket（订阅 USDC Token 账户）
   * 每批最多 50 个账户
   */
  private async batchSubscribe(addresses: string[]): Promise<void> {
    if (!this.usdcMint) {
      this.logger.warn(
        'USDC mint not configured, skipping WebSocket subscription',
      );
      return;
    }

    for (let i = 0; i < addresses.length; i += this.WS_BATCH_SIZE) {
      const batch = addresses.slice(i, i + this.WS_BATCH_SIZE);
      const subscriptionIds: number[] = [];

      for (const walletAddress of batch) {
        try {
          const walletPubkey = new PublicKey(walletAddress);
          // 订阅 USDC ATA 账户变化
          const ataAddress = getAssociatedTokenAddressSync(
            this.usdcMint!,
            walletPubkey,
          );

          const subscriptionId = this.connection.onAccountChange(
            ataAddress,
            (accountInfo: AccountInfo<Buffer>) => {
              this.handleAccountChange(walletAddress, accountInfo);
            },
            'confirmed',
          );

          subscriptionIds.push(subscriptionId);
          this.subscribedAddresses.add(walletAddress);
          this.ataToWallet.set(ataAddress.toBase58(), walletAddress);
        } catch (error) {
          this.logger.error(
            `Failed to subscribe to USDC account for ${walletAddress}: ${error.message}`,
          );
        }
      }

      if (subscriptionIds.length > 0) {
        this.subscriptionBatches.push({
          subscriptionIds,
          addresses: batch,
        });
      }

      // 批次间延迟
      if (i + this.WS_BATCH_SIZE < addresses.length) {
        await this.delay(50);
      }
    }

    this.logger.log(
      `Subscribed to ${this.subscribedAddresses.size} USDC accounts in ${this.subscriptionBatches.length} batches`,
    );
  }

  /**
   * 处理 USDC Token 账户变化事件
   */
  private handleAccountChange(
    walletAddress: string,
    accountInfo: AccountInfo<Buffer>,
  ): void {
    // 解析 SPL Token 账户余额
    let balance = 0;
    if (accountInfo?.data && accountInfo.data.length >= 72) {
      const dataView = new DataView(
        accountInfo.data.buffer,
        accountInfo.data.byteOffset,
        accountInfo.data.byteLength,
      );
      // amount 在 offset 64，是 u64 little-endian
      balance = Number(dataView.getBigUint64(64, true));
    }

    const oldEntry = this.balanceCache.get(walletAddress);
    const oldBalance = oldEntry?.balance ?? 0;

    this.updateCache(walletAddress, balance);

    // 只在余额变化时记录日志
    if (balance !== oldBalance) {
      this.logger.debug(
        `Wallet ${walletAddress.slice(0, 8)}... USDC balance changed: ${oldBalance} -> ${balance}`,
      );
    }
  }

  /**
   * 取消所有订阅
   */
  private async unsubscribeAll(): Promise<void> {
    for (const batch of this.subscriptionBatches) {
      for (const subscriptionId of batch.subscriptionIds) {
        try {
          await this.connection.removeAccountChangeListener(subscriptionId);
        } catch (error) {
          this.logger.debug(
            `Failed to unsubscribe ${subscriptionId}: ${error.message}`,
          );
        }
      }
    }
    this.subscriptionBatches = [];
    this.subscribedAddresses.clear();
    this.ataToWallet.clear();
    this.logger.log('Unsubscribed from all USDC accounts');
  }

  /**
   * 启动定期刷新定时器
   */
  private startRefreshTimer(): void {
    this.refreshTimer = setInterval(() => {
      this.refreshAllBalances().catch((error) => {
        this.logger.error(`Refresh failed: ${error.message}`);
      });
    }, this.REFRESH_INTERVAL_MS);

    this.logger.log(
      `Balance refresh timer started (interval: ${this.REFRESH_INTERVAL_MS}ms)`,
    );
  }

  /**
   * 刷新所有已注册钱包的余额
   */
  private async refreshAllBalances(): Promise<void> {
    const addresses = Array.from(this.subscribedAddresses);
    if (addresses.length === 0) return;

    this.logger.debug(`Refreshing ${addresses.length} wallet balances...`);
    await this.batchFetchBalances(addresses);
  }

  /**
   * 延迟工具函数
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ========== 调试/统计方法 ==========

  /**
   * 获取缓存统计信息
   */
  getStats(): {
    cachedCount: number;
    subscribedCount: number;
    batchCount: number;
  } {
    return {
      cachedCount: this.balanceCache.size,
      subscribedCount: this.subscribedAddresses.size,
      batchCount: this.subscriptionBatches.length,
    };
  }
}
