import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { parseRedisUrl } from '../redis';

/**
 * 事件类型枚举
 */
export enum EventBusChannel {
  TRENCH_UPDATE = 'trench:update',
  PRICE_UPDATE = 'trench:price',
  TRANSACTION = 'trench:transaction',
  LEADERBOARD_UPDATE = 'trench:leaderboard',
  // Agent 调度相关事件
  AGENT_STATUS_CHANGE = 'agent:status',
  // Agent 思考过程事件（thinking / decision）
  AGENT_THINK_REASON = 'agent:think-reason',
  // Agent 策略更新事件（立即生效）
  AGENT_STRATEGY_UPDATE = 'agent:strategy-update',
  // 用户钱包创建事件（通知 WalletStreamService 动态订阅）
  WALLET_CREATED = 'wallet:created',
}

/**
 * Agent 状态变更事件数据
 */
export interface AgentStatusChangeEvent {
  agentId: string;
  status: 'ACTIVE' | 'PAUSED';
  skipTrenchId: bigint | null;
  immediate?: boolean; // 是否立即执行
}

/**
 * Agent 思考过程事件数据
 * - status: 'thinking' - LLM 开始思考
 * - status: 'action' | 'inaction' - 决策完成
 */
export interface AgentThinkReasonEvent {
  turnkeyAddress: string; // Turnkey 钱包 Solana 地址，用于路由到用户房间
  status: 'thinking' | 'action' | 'inaction';
  phase: 'bidding' | 'trading' | 'settlement';
  trenchId: string; // 链上 trench ID
  // 以下字段仅在 status 为 action/inaction 时有值
  content?: string; // 分析 + 理由内容
  action?: string; // 格式化动作字符串 (BUY:50%, SELL:MAX, HOLD)
}

/**
 * Agent 策略更新事件数据
 * 当用户更新策略时发布，Worker 立即刷新该 Agent 的策略配置
 */
export interface AgentStrategyUpdateEvent {
  agentId: string;
  bettingStrategyPrompt?: string;
  tradingStrategyPrompt?: string;
}

/**
 * 钱包创建事件数据
 * 当用户创建 Turnkey 钱包时发布，WalletStreamService 订阅此事件动态添加钱包监听
 */
export interface WalletCreatedEvent {
  userId: string;
  address: string;
}

/**
 * 事件总线服务
 * 使用 Redis Pub/Sub 实现跨进程事件通信
 *
 * Worker 进程发布事件 -> Redis -> API 进程订阅并推送 WebSocket
 *
 * 使用 ioredis（BullMQ 的依赖，无需额外安装）
 */
@Injectable()
export class EventBusService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventBusService.name);
  private publisher: Redis | null = null;
  private subscriber: Redis | null = null;
  private isConnected = false;
  private eventHandlers: Map<string, ((data: any) => void)[]> = new Map();

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('redis.url');
    if (!redisUrl) {
      this.logger.warn('Redis URL not configured, EventBus will be disabled');
      return;
    }

    try {
      const options = parseRedisUrl(redisUrl, {
        maxRetriesPerRequest: 3,
        lazyConnect: true,
      });

      // 创建发布者客户端
      this.publisher = new Redis(options);
      await this.publisher.connect();

      // 创建订阅者客户端（Pub/Sub 需要单独的连接）
      this.subscriber = new Redis(options);
      await this.subscriber.connect();

      // 监听订阅消息
      this.subscriber.on('message', (channel: string, message: string) => {
        try {
          const data = JSON.parse(message);
          const handlers = this.eventHandlers.get(channel) || [];
          handlers.forEach((h) => {
            try {
              h(data);
            } catch (err) {
              this.logger.error(`Handler error: ${err.message}`);
            }
          });
        } catch (error) {
          this.logger.error(`Failed to parse message: ${error.message}`);
        }
      });

      this.isConnected = true;
      this.logger.log('EventBus connected to Redis (ioredis)');
    } catch (error) {
      this.logger.error(`Failed to connect to Redis: ${error.message}`);
    }
  }

  async onModuleDestroy() {
    if (this.publisher) {
      this.publisher.disconnect();
    }
    if (this.subscriber) {
      this.subscriber.disconnect();
    }
  }

  /**
   * 发布事件
   */
  async publish(channel: EventBusChannel, data: any): Promise<void> {
    if (!this.isConnected || !this.publisher) {
      this.logger.warn('EventBus not connected, skipping publish');
      return;
    }

    try {
      const message = JSON.stringify(data);
      await this.publisher.publish(channel, message);
      this.logger.debug(`Published event to ${channel}`);
    } catch (error) {
      this.logger.error(`Failed to publish event: ${error.message}`);
    }
  }

  /**
   * 订阅事件
   */
  async subscribe(
    channel: EventBusChannel,
    handler: (data: any) => void,
  ): Promise<void> {
    if (!this.isConnected || !this.subscriber) {
      this.logger.warn('EventBus not connected, skipping subscribe');
      return;
    }

    // 存储处理器
    if (!this.eventHandlers.has(channel)) {
      this.eventHandlers.set(channel, []);
      // 订阅 Redis 频道
      await this.subscriber.subscribe(channel);
      this.logger.log(`Subscribed to channel: ${channel}`);
    }

    this.eventHandlers.get(channel)?.push(handler);
  }

  /**
   * 取消订阅
   */
  async unsubscribe(channel: EventBusChannel): Promise<void> {
    if (!this.isConnected || !this.subscriber) {
      return;
    }

    await this.subscriber.unsubscribe(channel);
    this.eventHandlers.delete(channel);
    this.logger.log(`Unsubscribed from channel: ${channel}`);
  }
}
