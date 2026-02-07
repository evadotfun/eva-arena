import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import BigNumber from 'bignumber.js';
import Redis from 'ioredis';

import { parseRedisUrl } from '../redis';

/**
 * Trench 实时数据缓存结构
 */
export interface TrenchRealtimeData {
  tokenPriceUsdc: string | null;
  totalDepositedUsdc: string;
  activeAgentsCount: number;
  participantCount: number;
  transactionCount: number;
  updatedAt: number; // timestamp
}

/**
 * 排行榜缓存条目结构
 */
export interface LeaderboardCacheEntry {
  userAddress: string;
  tokenBalance: string;
  rank: number;
}

/**
 * Trench 缓存服务
 * 使用 Redis Hash 结构存储 Trench 实时数据
 *
 * Hash Key: trench:realtime:{trenchId}
 * Hash Fields: tokenPriceUsdc, totalDepositedUsdc, activeAgentsCount, etc.
 */
@Injectable()
export class TrenchCacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TrenchCacheService.name);
  private redis: Redis | null = null;
  private isConnected = false;

  // Redis Key 前缀
  private readonly KEY_PREFIX = 'trench:realtime:';
  // 缓存过期时间: 2 小时
  private readonly CACHE_TTL = 2 * 60 * 60;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('redis.url');
    if (!redisUrl) {
      this.logger.warn(
        'Redis URL not configured, TrenchCacheService will be disabled',
      );
      return;
    }

    try {
      const options = parseRedisUrl(redisUrl, {
        maxRetriesPerRequest: 3,
        lazyConnect: true,
      });
      this.redis = new Redis(options);
      await this.redis.connect();
      this.isConnected = true;
      this.logger.log(
        `TrenchCacheService connected to Redis (db: ${options.db})`,
      );
    } catch (error) {
      this.logger.error(`Failed to connect to Redis: ${error.message}`);
    }
  }

  async onModuleDestroy() {
    if (this.redis) {
      this.redis.disconnect();
    }
  }

  /**
   * 获取 Redis Key
   */
  private getKey(trenchId: number): string {
    return `${this.KEY_PREFIX}${trenchId}`;
  }

  /**
   * 获取 Trench 实时数据
   */
  async get(trenchId: number): Promise<TrenchRealtimeData | null> {
    if (!this.isConnected || !this.redis) {
      return null;
    }

    try {
      const key = this.getKey(trenchId);
      const data = await this.redis.hgetall(key);

      if (!data || Object.keys(data).length === 0) {
        return null;
      }

      return {
        tokenPriceUsdc: data.tokenPriceUsdc || null,
        totalDepositedUsdc: data.totalDepositedUsdc || '0',
        activeAgentsCount: parseInt(data.activeAgentsCount || '0', 10),
        participantCount: parseInt(data.participantCount || '0', 10),
        transactionCount: parseInt(data.transactionCount || '0', 10),
        updatedAt: parseInt(data.updatedAt || '0', 10),
      };
    } catch (error) {
      this.logger.error(
        `Failed to get trench cache for ${trenchId}: ${error.message}`,
      );
      return null;
    }
  }

  /**
   * 设置 Trench 实时数据（完整更新）
   */
  async set(trenchId: number, data: TrenchRealtimeData): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      const hashData: Record<string, string> = {
        tokenPriceUsdc: data.tokenPriceUsdc || '',
        totalDepositedUsdc: data.totalDepositedUsdc,
        activeAgentsCount: data.activeAgentsCount.toString(),
        participantCount: data.participantCount.toString(),
        transactionCount: data.transactionCount.toString(),
        updatedAt: data.updatedAt.toString(),
      };

      await this.redis.hset(key, hashData);
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to set trench cache for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 更新 Token 价格
   */
  async updateTokenPrice(
    trenchId: number,
    priceUsdc: string | null,
  ): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hset(key, {
        tokenPriceUsdc: priceUsdc || '',
        updatedAt: Date.now().toString(),
      });
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to update token price for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 更新总存入 USDC
   */
  async updateTotalDepositedUsdc(
    trenchId: number,
    totalDepositedUsdc: string,
  ): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hset(key, {
        totalDepositedUsdc,
        updatedAt: Date.now().toString(),
      });
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to update totalDepositedUsdc for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 更新活跃 Agents 数量
   */
  async updateActiveAgentsCount(
    trenchId: number,
    count: number,
  ): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hset(key, {
        activeAgentsCount: count.toString(),
        updatedAt: Date.now().toString(),
      });
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to update activeAgentsCount for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 增加活跃 Agents 数量
   */
  async incrementActiveAgentsCount(trenchId: number): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hincrby(key, 'activeAgentsCount', 1);
      await this.redis.hset(key, 'updatedAt', Date.now().toString());
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to increment activeAgentsCount for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 更新参与者数量
   */
  async updateParticipantCount(trenchId: number, count: number): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hset(key, {
        participantCount: count.toString(),
        updatedAt: Date.now().toString(),
      });
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to update participantCount for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 增加参与者数量
   */
  async incrementParticipantCount(trenchId: number): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hincrby(key, 'participantCount', 1);
      await this.redis.hset(key, 'updatedAt', Date.now().toString());
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to increment participantCount for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 增加交易数量
   */
  async incrementTransactionCount(trenchId: number): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hincrby(key, 'transactionCount', 1);
      await this.redis.hset(key, 'updatedAt', Date.now().toString());
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to increment transactionCount for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 更新 totalBidUsdc
   */
  async updateTotalBidUsdc(
    trenchId: number,
    totalBidUsdc: string,
  ): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.hset(key, {
        totalBidUsdc,
        updatedAt: Date.now().toString(),
      });
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to update totalBidUsdc for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 批量更新多个字段
   */
  async updateFields(
    trenchId: number,
    fields: Partial<Omit<TrenchRealtimeData, 'updatedAt'>>,
  ): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      const hashData: Record<string, string> = {
        updatedAt: Date.now().toString(),
      };

      if (fields.tokenPriceUsdc !== undefined) {
        hashData.tokenPriceUsdc = fields.tokenPriceUsdc || '';
      }
      if (fields.totalDepositedUsdc !== undefined) {
        hashData.totalDepositedUsdc = fields.totalDepositedUsdc;
      }
      if (fields.activeAgentsCount !== undefined) {
        hashData.activeAgentsCount = fields.activeAgentsCount.toString();
      }
      if (fields.participantCount !== undefined) {
        hashData.participantCount = fields.participantCount.toString();
      }
      if (fields.transactionCount !== undefined) {
        hashData.transactionCount = fields.transactionCount.toString();
      }

      await this.redis.hset(key, hashData);
      await this.redis.expire(key, this.CACHE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to update fields for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 删除 Trench 缓存
   */
  async delete(trenchId: number): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getKey(trenchId);
      await this.redis.del(key);
    } catch (error) {
      this.logger.error(
        `Failed to delete trench cache for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 尝试获取分布式锁
   * @param lockKey 锁的唯一标识
   * @param ttlSeconds 锁的过期时间（秒）
   * @returns 是否成功获取锁
   */
  async acquireLock(lockKey: string, ttlSeconds: number): Promise<boolean> {
    if (!this.isConnected || !this.redis) {
      // 如果 Redis 不可用，返回 true 允许继续执行（降级策略）
      this.logger.warn(
        `Redis not available for lock: ${lockKey}, allowing execution`,
      );
      return true;
    }

    try {
      // 使用 SET NX EX 原子操作
      const result = await this.redis.set(
        `lock:${lockKey}`,
        Date.now().toString(),
        'EX',
        ttlSeconds,
        'NX',
      );
      return result === 'OK';
    } catch (error) {
      this.logger.error(`Failed to acquire lock ${lockKey}: ${error.message}`);
      // 出错时返回 true，降级为允许执行
      return true;
    }
  }

  /**
   * 释放分布式锁
   * @param lockKey 锁的唯一标识
   */
  async releaseLock(lockKey: string): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      await this.redis.del(`lock:${lockKey}`);
    } catch (error) {
      this.logger.error(`Failed to release lock ${lockKey}: ${error.message}`);
    }
  }

  // ============== 排行榜缓存 (Redis Sorted Set, 5 分钟 TTL) ==============
  // 缓存 key: trench:leaderboard:{trenchId}:{phase}
  // 使用 Sorted Set 存储排行榜数据，score 为排序分数

  private readonly LEADERBOARD_KEY_PREFIX = 'trench:leaderboard:';
  private readonly LEADERBOARD_TTL = 5 * 60; // 5 分钟

  /**
   * 获取排行榜缓存 key
   */
  private getLeaderboardKey(
    trenchId: number,
    phase: 'bidding' | 'trading' | 'settlement',
  ): string {
    return `${this.LEADERBOARD_KEY_PREFIX}${trenchId}:${phase}`;
  }

  /**
   * 设置排行榜缓存
   * 使用 Redis Hash 存储完整排行榜数据
   * @param trenchId Trench 数据库 ID
   * @param phase 阶段
   * @param entries 排行榜条目数组（已排序）
   */
  async setLeaderboard(
    trenchId: number,
    phase: 'bidding' | 'trading' | 'settlement',
    entries: Array<{ userAddress: string; tokenBalance: string; rank: number }>,
  ): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getLeaderboardKey(trenchId, phase);

      // 使用 JSON 序列化存储整个排行榜
      await this.redis.set(
        key,
        JSON.stringify(entries),
        'EX',
        this.LEADERBOARD_TTL,
      );

      this.logger.debug(
        `[Leaderboard Cache] Set cache for trench=${trenchId} phase=${phase} entries=${entries.length}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to set leaderboard cache for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 获取排行榜缓存
   * @param trenchId Trench 数据库 ID
   * @param phase 阶段
   * @returns 排行榜条目数组，或 null（缓存未命中）
   */
  async getLeaderboard(
    trenchId: number,
    phase: 'bidding' | 'trading' | 'settlement',
  ): Promise<Array<{
    userAddress: string;
    tokenBalance: string;
    rank: number;
  }> | null> {
    if (!this.isConnected || !this.redis) {
      return null;
    }

    try {
      const key = this.getLeaderboardKey(trenchId, phase);
      const data = await this.redis.get(key);

      if (!data) {
        return null;
      }

      return JSON.parse(data);
    } catch (error) {
      this.logger.error(
        `Failed to get leaderboard cache for ${trenchId}: ${error.message}`,
      );
      return null;
    }
  }

  /**
   * 删除排行榜缓存
   * @param trenchId Trench 数据库 ID
   * @param phase 阶段（可选，不传则删除所有阶段）
   */
  async deleteLeaderboard(
    trenchId: number,
    phase?: 'bidding' | 'trading' | 'settlement',
  ): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      if (phase) {
        const key = this.getLeaderboardKey(trenchId, phase);
        await this.redis.del(key);
      } else {
        // 删除所有阶段的缓存
        const phases = ['bidding', 'trading', 'settlement'] as const;
        await Promise.all(
          phases.map((p) =>
            this.redis!.del(this.getLeaderboardKey(trenchId, p)),
          ),
        );
      }
    } catch (error) {
      this.logger.error(
        `Failed to delete leaderboard cache for ${trenchId}: ${error.message}`,
      );
    }
  }

  // ============== Token 价格缓存 (独立 key, 1 hour TTL) ==============
  // 缓存 key: trench:token_price:{trenchId}
  // 用于 getCurrentTrench 接口返回实时价格

  private readonly TOKEN_PRICE_KEY_PREFIX = 'trench:token_price:';
  private readonly TOKEN_PRICE_TTL = 60 * 60; // 1 hour in seconds
  // Token 初始供应量: 0.5B = 500,000,000 (with 6 decimals)
  private readonly INITIAL_TOKEN_SUPPLY = '500000000000000';

  /**
   * 设置 Trench Token 价格缓存
   * @param trenchId Trench 数据库 ID
   * @param priceUsdc Token 价格 (USDC)
   */
  async setTokenPriceUsdc(trenchId: number, priceUsdc: string): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      const key = `${this.TOKEN_PRICE_KEY_PREFIX}${trenchId}`;
      await this.redis.set(key, priceUsdc, 'EX', this.TOKEN_PRICE_TTL);
    } catch (error) {
      this.logger.error(
        `Failed to set token price for ${trenchId}: ${error.message}`,
      );
    }
  }

  /**
   * 获取 Trench Token 价格缓存
   * @param trenchId Trench 数据库 ID
   * @returns Token 价格 (USDC) 或 null
   */
  async getTokenPriceUsdc(trenchId: number): Promise<string | null> {
    if (!this.isConnected || !this.redis) {
      return null;
    }

    try {
      const key = `${this.TOKEN_PRICE_KEY_PREFIX}${trenchId}`;
      return await this.redis.get(key);
    } catch (error) {
      this.logger.error(
        `Failed to get token price for ${trenchId}: ${error.message}`,
      );
      return null;
    }
  }

  /**
   * 获取 Trench Token 价格，带有降级逻辑
   * 优先从 Redis 缓存获取，如果没有则使用默认公式计算
   *
   * 默认公式: (prizePoolAmount / 10^6) / (tokenSupply / 10^6)
   * USDC 精度: 6 位 (1 USDC = 10^6 atomic units)
   * Token 精度: 6 位 (1 Token = 10^6 最小单位)
   *
   * @param trenchId Trench 数据库 ID
   * @param prizePoolReserves 奖池储备金额 (USDC atomic units)
   * @returns Token 价格 (USDC, 以 string 表示)
   */
  async getTokenPriceUsdcWithFallback(
    trenchId: number,
    prizePoolReserves: string,
  ): Promise<string> {
    // 尝试从 Redis 获取缓存的价格
    const cachedPrice = await this.getTokenPriceUsdc(trenchId);
    if (cachedPrice) {
      return cachedPrice;
    }

    // 如果没有缓存，使用默认公式计算
    // tokenPriceUsdc = (prizePoolReserves / 10^6) / (tokenSupply / 10^6)
    //              = prizePoolReserves / tokenSupply
    // USDC 和 Token 都是 6 位精度，无需额外调整
    const prizePool = new BigNumber(prizePoolReserves || '0');
    const supply = new BigNumber(this.INITIAL_TOKEN_SUPPLY);

    if (supply.isZero()) {
      return '0';
    }

    // USDC 6 位精度, Token 6 位精度，直接计算
    const priceUsdc = prizePool.dividedBy(supply);

    return priceUsdc.toFixed();
  }
}
