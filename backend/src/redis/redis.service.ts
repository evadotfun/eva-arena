import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis, { RedisOptions } from 'ioredis';

import { ErrorCode } from '../common/constants/error-code.constant';
import { BusinessException } from '../common/exceptions';

/**
 * 解析 Redis URL 并返回 Redis 连接选项
 * 显式解析 db 编号以确保兼容性
 * @param redisUrl Redis 连接 URL (e.g., redis://user:pass@host:port/1)
 * @param extraOptions 额外的 Redis 选项
 * @returns Redis 连接选项
 */
export function parseRedisUrl(
  redisUrl: string,
  extraOptions: Partial<RedisOptions> = {},
): RedisOptions {
  const url = new URL(redisUrl);
  const dbFromPath = url.pathname?.replace('/', '');
  const db = dbFromPath ? parseInt(dbFromPath, 10) : 0;

  return {
    host: url.hostname,
    port: parseInt(url.port, 10) || 6379,
    password: url.password || undefined,
    username:
      url.username && url.username !== 'default' ? url.username : undefined,
    db,
    ...extraOptions,
  };
}

/**
 * Redis 服务
 * 提供分布式锁和通用 Redis 操作
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private redis: Redis | null = null;
  private isConnected = false;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('redis.url');
    if (!redisUrl) {
      this.logger.warn(
        'Redis URL not configured, RedisService will be disabled',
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
      this.logger.log(`RedisService connected to Redis (db: ${options.db})`);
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
   * 检查 Redis 是否已连接
   */
  isRedisConnected(): boolean {
    return this.isConnected && this.redis !== null;
  }

  /**
   * 获取 Redis 客户端实例
   */
  getClient(): Redis | null {
    return this.redis;
  }

  /**
   * 尝试获取分布式锁
   * @param lockKey 锁的唯一标识
   * @param ttlSeconds 锁的过期时间（秒），默认 30 秒
   * @returns 是否成功获取锁
   */
  async acquireLock(lockKey: string, ttlSeconds = 30): Promise<boolean> {
    if (!this.isConnected || !this.redis) {
      // 如果 Redis 不可用，返回 true 允许继续执行（降级策略）
      this.logger.warn(
        `Redis not available for lock: ${lockKey}, allowing execution (degraded mode)`,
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

  /**
   * 使用分布式锁执行操作
   * 确保同一时间只有一个操作在执行
   *
   * @param lockKey 锁的唯一标识
   * @param fn 需要执行的异步操作
   * @param options 配置选项
   * @returns 操作的返回值
   * @throws BusinessException 当无法获取锁时抛出异常
   *
   * @example
   * ```typescript
   * const result = await redisService.withLock(
   *   `create_agent:${userId}`,
   *   async () => {
   *     // 执行需要加锁的操作
   *     return await createAgent(userId, dto);
   *   },
   *   { ttlSeconds: 10, throwOnLockFail: true }
   * );
   * ```
   */
  async withLock<T>(
    lockKey: string,
    fn: () => Promise<T>,
    options: {
      /** 锁的过期时间（秒），默认 30 秒 */
      ttlSeconds?: number;
      /** 无法获取锁时是否抛出异常，默认 true */
      throwOnLockFail?: boolean;
      /** 获取锁失败时的自定义错误码 */
      errorCode?: ErrorCode;
    } = {},
  ): Promise<T> {
    const { ttlSeconds = 30, throwOnLockFail = true, errorCode } = options;

    const lockAcquired = await this.acquireLock(lockKey, ttlSeconds);

    if (!lockAcquired) {
      this.logger.warn(`Failed to acquire lock: ${lockKey}`);
      if (throwOnLockFail) {
        throw new BusinessException(
          errorCode ?? ErrorCode.OPERATION_LOCKED,
          `Operation is currently locked, please try again later`,
        );
      }
      // 如果不抛出异常，返回 undefined（调用者需要处理这种情况）
      return undefined as T;
    }

    try {
      return await fn();
    } finally {
      await this.releaseLock(lockKey);
    }
  }

  /**
   * 设置键值对
   * @param key 键
   * @param value 值
   * @param ttlSeconds 过期时间（秒），可选
   */
  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      if (ttlSeconds) {
        await this.redis.set(key, value, 'EX', ttlSeconds);
      } else {
        await this.redis.set(key, value);
      }
    } catch (error) {
      this.logger.error(`Failed to set key ${key}: ${error.message}`);
    }
  }

  /**
   * 获取值
   * @param key 键
   * @returns 值或 null
   */
  async get(key: string): Promise<string | null> {
    if (!this.isConnected || !this.redis) {
      return null;
    }

    try {
      return await this.redis.get(key);
    } catch (error) {
      this.logger.error(`Failed to get key ${key}: ${error.message}`);
      return null;
    }
  }

  /**
   * 删除键
   * @param key 键
   */
  async del(key: string): Promise<void> {
    if (!this.isConnected || !this.redis) {
      return;
    }

    try {
      await this.redis.del(key);
    } catch (error) {
      this.logger.error(`Failed to delete key ${key}: ${error.message}`);
    }
  }

  /**
   * 发布消息到频道
   * @param channel 频道名称
   * @param message 消息内容
   */
  async publish(channel: string, message: string): Promise<void> {
    if (!this.isConnected || !this.redis) {
      this.logger.warn(`Redis not available, cannot publish to ${channel}`);
      return;
    }

    try {
      await this.redis.publish(channel, message);
      this.logger.debug(`Published message to ${channel}: ${message}`);
    } catch (error) {
      this.logger.error(`Failed to publish to ${channel}: ${error.message}`);
    }
  }

  /**
   * 获取一个用于订阅的独立 Redis 客户端
   * 注意：订阅客户端一旦进入订阅模式，就只能执行订阅相关命令
   * @returns 订阅用的 Redis 客户端或 null
   */
  getSubscriber(): Redis | null {
    const redisUrl = this.configService.get<string>('redis.url');
    if (!redisUrl) {
      return null;
    }

    try {
      const options = parseRedisUrl(redisUrl, {
        maxRetriesPerRequest: 3,
        lazyConnect: false,
      });
      return new Redis(options);
    } catch (error) {
      this.logger.error(`Failed to create subscriber: ${error.message}`);
      return null;
    }
  }
}
