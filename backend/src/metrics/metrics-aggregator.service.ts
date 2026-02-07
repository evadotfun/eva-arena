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
 * Redis 键前缀
 */
const REDIS_METRICS_PREFIX = 'eva:metrics:';

/**
 * RPC 指标数据
 */
export interface RpcMetricsData {
  method: string;
  module: 'agent' | 'stream' | 'scanner' | 'indexer' | 'api';
  durationMs: number;
  success: boolean;
  errorType?: 'timeout' | 'connection' | 'rpc_error' | 'unknown';
}

/**
 * LLM 指标数据
 */
export interface LlmMetricsData {
  provider: string;
  model: string;
  phase: 'bidding' | 'trading' | 'settlement';
  promptTokens: number;
  completionTokens: number;
  estimatedCost: number;
}

/**
 * Turnkey 指标数据
 */
export interface TurnkeyMetricsData {
  operation: 'createWallet' | 'signTransaction' | 'signRawPayload';
  success: boolean;
  durationMs: number;
}

/**
 * 指标聚合器服务（Worker 端使用）
 *
 * 在 Worker 进程中收集指标，定期批量发送到 Redis。
 * API 进程的 MetricsCollectorService 会读取这些数据并更新 Prometheus。
 *
 * 使用 Redis Hash 存储聚合数据：
 * - eva:metrics:rpc:calls -> { "getBalance:agent": 100, ... }
 * - eva:metrics:rpc:duration -> { "getBalance:agent": 5000, ... } (总毫秒数)
 * - eva:metrics:rpc:errors -> { "getBalance:agent:timeout": 5, ... }
 * - eva:metrics:llm:calls -> { "deepseek:deepseek-chat:bidding": 50, ... }
 * - eva:metrics:llm:tokens:prompt -> { "deepseek": 100000, ... }
 * - eva:metrics:llm:tokens:completion -> { "deepseek": 50000, ... }
 * - eva:metrics:llm:cost -> { "deepseek": 0.5, ... }
 * - eva:metrics:turnkey:calls -> { "createWallet:true": 10, ... }
 * - eva:metrics:turnkey:duration -> { "createWallet": 5000, ... }
 */
@Injectable()
export class MetricsAggregatorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsAggregatorService.name);
  private redis: Redis | null = null;
  private flushInterval: NodeJS.Timeout | null = null;

  // 本地缓冲区（批量发送）
  private rpcCallsBuffer: Map<string, number> = new Map();
  private rpcDurationBuffer: Map<string, number> = new Map();
  private rpcErrorsBuffer: Map<string, number> = new Map();
  private llmCallsBuffer: Map<string, number> = new Map();
  private llmTokensPromptBuffer: Map<string, number> = new Map();
  private llmTokensCompletionBuffer: Map<string, number> = new Map();
  private llmCostBuffer: Map<string, number> = new Map();
  private turnkeyCallsBuffer: Map<string, number> = new Map();
  private turnkeyDurationBuffer: Map<string, number> = new Map();

  // 刷新间隔（毫秒）
  private readonly FLUSH_INTERVAL_MS = 5000;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    if (!redisUrl) {
      this.logger.warn(
        'REDIS_URL not configured, metrics aggregation disabled',
      );
      return;
    }

    try {
      const options = parseRedisUrl(redisUrl);
      this.redis = new Redis(options);
      this.logger.log(
        `MetricsAggregatorService connected to Redis (db: ${options.db})`,
      );

      // 启动定期刷新
      this.flushInterval = setInterval(() => {
        this.flushToRedis().catch((err) => {
          this.logger.error(`Failed to flush metrics to Redis: ${err.message}`);
        });
      }, this.FLUSH_INTERVAL_MS);
    } catch (error) {
      this.logger.error(`Failed to connect to Redis: ${error.message}`);
    }
  }

  async onModuleDestroy() {
    // 清理定时器
    if (this.flushInterval) {
      clearInterval(this.flushInterval);
    }

    // 最后一次刷新
    await this.flushToRedis();

    // 关闭连接
    if (this.redis) {
      await this.redis.quit();
    }
  }

  /**
   * 记录 RPC 调用（Worker 端调用）
   */
  recordRpcCall(data: RpcMetricsData): void {
    const callKey = `${data.method}:${data.module}`;

    // 增加调用计数
    this.rpcCallsBuffer.set(
      callKey,
      (this.rpcCallsBuffer.get(callKey) || 0) + 1,
    );

    // 累加延迟
    this.rpcDurationBuffer.set(
      callKey,
      (this.rpcDurationBuffer.get(callKey) || 0) + data.durationMs,
    );

    // 如果失败，记录错误
    if (!data.success && data.errorType) {
      const errorKey = `${data.method}:${data.module}:${data.errorType}`;
      this.rpcErrorsBuffer.set(
        errorKey,
        (this.rpcErrorsBuffer.get(errorKey) || 0) + 1,
      );
    }
  }

  /**
   * 记录 LLM 调用（Worker 端调用）
   */
  recordLlmCall(data: LlmMetricsData): void {
    const callKey = `${data.provider}:${data.model}:${data.phase}`;

    // 调用计数
    this.llmCallsBuffer.set(
      callKey,
      (this.llmCallsBuffer.get(callKey) || 0) + 1,
    );

    // Token 使用量
    this.llmTokensPromptBuffer.set(
      data.provider,
      (this.llmTokensPromptBuffer.get(data.provider) || 0) + data.promptTokens,
    );
    this.llmTokensCompletionBuffer.set(
      data.provider,
      (this.llmTokensCompletionBuffer.get(data.provider) || 0) +
        data.completionTokens,
    );

    // 成本
    this.llmCostBuffer.set(
      data.provider,
      (this.llmCostBuffer.get(data.provider) || 0) + data.estimatedCost,
    );
  }

  /**
   * 记录 Turnkey 调用（Worker 端调用）
   */
  recordTurnkeyCall(data: TurnkeyMetricsData): void {
    const callKey = `${data.operation}:${data.success}`;

    // 调用计数
    this.turnkeyCallsBuffer.set(
      callKey,
      (this.turnkeyCallsBuffer.get(callKey) || 0) + 1,
    );

    // 延迟
    this.turnkeyDurationBuffer.set(
      data.operation,
      (this.turnkeyDurationBuffer.get(data.operation) || 0) + data.durationMs,
    );
  }

  /**
   * 将缓冲区数据刷新到 Redis
   */
  private async flushToRedis(): Promise<void> {
    if (!this.redis) return;

    const pipeline = this.redis.pipeline();

    // RPC 调用计数
    for (const [key, value] of this.rpcCallsBuffer) {
      pipeline.hincrbyfloat(`${REDIS_METRICS_PREFIX}rpc:calls`, key, value);
    }

    // RPC 延迟
    for (const [key, value] of this.rpcDurationBuffer) {
      pipeline.hincrbyfloat(`${REDIS_METRICS_PREFIX}rpc:duration`, key, value);
    }

    // RPC 错误
    for (const [key, value] of this.rpcErrorsBuffer) {
      pipeline.hincrbyfloat(`${REDIS_METRICS_PREFIX}rpc:errors`, key, value);
    }

    // LLM 调用计数
    for (const [key, value] of this.llmCallsBuffer) {
      pipeline.hincrbyfloat(`${REDIS_METRICS_PREFIX}llm:calls`, key, value);
    }

    // LLM Token - Prompt
    for (const [key, value] of this.llmTokensPromptBuffer) {
      pipeline.hincrbyfloat(
        `${REDIS_METRICS_PREFIX}llm:tokens:prompt`,
        key,
        value,
      );
    }

    // LLM Token - Completion
    for (const [key, value] of this.llmTokensCompletionBuffer) {
      pipeline.hincrbyfloat(
        `${REDIS_METRICS_PREFIX}llm:tokens:completion`,
        key,
        value,
      );
    }

    // LLM 成本
    for (const [key, value] of this.llmCostBuffer) {
      pipeline.hincrbyfloat(`${REDIS_METRICS_PREFIX}llm:cost`, key, value);
    }

    // Turnkey 调用计数
    for (const [key, value] of this.turnkeyCallsBuffer) {
      pipeline.hincrbyfloat(`${REDIS_METRICS_PREFIX}turnkey:calls`, key, value);
    }

    // Turnkey 延迟
    for (const [key, value] of this.turnkeyDurationBuffer) {
      pipeline.hincrbyfloat(
        `${REDIS_METRICS_PREFIX}turnkey:duration`,
        key,
        value,
      );
    }

    // 执行 pipeline
    await pipeline.exec();

    // 清空缓冲区
    this.rpcCallsBuffer.clear();
    this.rpcDurationBuffer.clear();
    this.rpcErrorsBuffer.clear();
    this.llmCallsBuffer.clear();
    this.llmTokensPromptBuffer.clear();
    this.llmTokensCompletionBuffer.clear();
    this.llmCostBuffer.clear();
    this.turnkeyCallsBuffer.clear();
    this.turnkeyDurationBuffer.clear();
  }
}
