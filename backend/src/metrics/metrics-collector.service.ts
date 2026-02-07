import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import Redis from 'ioredis';
import { Counter, Histogram } from 'prom-client';

import { parseRedisUrl } from '../redis';

/**
 * Redis 键前缀
 */
const REDIS_METRICS_PREFIX = 'eva:metrics:';

/**
 * 指标收集器服务（API 端使用）
 *
 * 定期从 Redis 读取 Worker 聚合的指标数据，并更新到 Prometheus。
 * 使用 GETDEL 模式：读取后删除，确保指标不会重复计算。
 */
@Injectable()
export class MetricsCollectorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsCollectorService.name);
  private redis: Redis | null = null;
  private collectInterval: NodeJS.Timeout | null = null;

  // 收集间隔（毫秒）- 与 Worker 刷新间隔对应
  private readonly COLLECT_INTERVAL_MS = 5000;

  // 上次读取的值（用于计算增量）
  private lastRpcCalls: Map<string, number> = new Map();
  private lastRpcDuration: Map<string, number> = new Map();
  private lastRpcErrors: Map<string, number> = new Map();
  private lastLlmCalls: Map<string, number> = new Map();
  private lastLlmTokensPrompt: Map<string, number> = new Map();
  private lastLlmTokensCompletion: Map<string, number> = new Map();
  private lastLlmCost: Map<string, number> = new Map();
  private lastTurnkeyCalls: Map<string, number> = new Map();
  private lastTurnkeyDuration: Map<string, number> = new Map();

  constructor(
    private readonly configService: ConfigService,
    // RPC 指标
    @InjectMetric('eva_rpc_call_total')
    private readonly rpcCallTotal: Counter<string>,
    @InjectMetric('eva_rpc_call_duration_seconds')
    private readonly rpcCallDuration: Histogram<string>,
    @InjectMetric('eva_rpc_error_total')
    private readonly rpcErrorTotal: Counter<string>,
    // LLM 指标
    @InjectMetric('eva_llm_call_total')
    private readonly llmCallTotal: Counter<string>,
    @InjectMetric('eva_llm_tokens_total')
    private readonly llmTokensTotal: Counter<string>,
    @InjectMetric('eva_llm_cost_usd_total')
    private readonly llmCostTotal: Counter<string>,
    // Turnkey 指标
    @InjectMetric('eva_turnkey_call_total')
    private readonly turnkeyCallTotal: Counter<string>,
    @InjectMetric('eva_turnkey_call_duration_seconds')
    private readonly turnkeyCallDuration: Histogram<string>,
  ) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    if (!redisUrl) {
      this.logger.warn('REDIS_URL not configured, metrics collection disabled');
      return;
    }

    try {
      const options = parseRedisUrl(redisUrl);
      this.redis = new Redis(options);
      this.logger.log(
        `MetricsCollectorService connected to Redis (db: ${options.db})`,
      );

      // 启动定期收集
      this.collectInterval = setInterval(() => {
        this.collectFromRedis().catch((err) => {
          this.logger.error(
            `Failed to collect metrics from Redis: ${err.message}`,
          );
        });
      }, this.COLLECT_INTERVAL_MS);
    } catch (error) {
      this.logger.error(`Failed to connect to Redis: ${error.message}`);
    }
  }

  async onModuleDestroy() {
    if (this.collectInterval) {
      clearInterval(this.collectInterval);
    }

    if (this.redis) {
      await this.redis.quit();
    }
  }

  /**
   * 从 Redis 收集指标并更新 Prometheus
   */
  private async collectFromRedis(): Promise<void> {
    if (!this.redis) return;

    try {
      // 收集 RPC 指标
      await this.collectRpcMetrics();

      // 收集 LLM 指标
      await this.collectLlmMetrics();

      // 收集 Turnkey 指标
      await this.collectTurnkeyMetrics();
    } catch (error) {
      this.logger.error(`Error collecting metrics: ${error.message}`);
    }
  }

  /**
   * 收集 RPC 指标
   */
  private async collectRpcMetrics(): Promise<void> {
    // RPC 调用计数
    const rpcCalls = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}rpc:calls`,
    );
    for (const [key, valueStr] of Object.entries(rpcCalls)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastRpcCalls.get(key) || 0;
      const delta = value - lastValue;

      if (delta > 0) {
        const [method, module] = key.split(':');
        this.rpcCallTotal.inc({ method, module }, delta);
      }

      this.lastRpcCalls.set(key, value);
    }

    // RPC 延迟（转换为秒）
    const rpcDuration = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}rpc:duration`,
    );
    for (const [key, valueStr] of Object.entries(rpcDuration)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastRpcDuration.get(key) || 0;
      const deltaMs = value - lastValue;

      if (deltaMs > 0) {
        const [method, module] = key.split(':');
        // 计算这个周期内的平均延迟
        const callsKey = key;
        const callsDelta =
          (this.lastRpcCalls.get(callsKey) || 0) -
          parseFloat(rpcCalls[callsKey] || '0');
        const callCount = Math.abs(callsDelta) || 1;
        const avgDurationSeconds = deltaMs / callCount / 1000;

        // 使用 observe 记录（Histogram 会自动分桶）
        this.rpcCallDuration.observe({ method, module }, avgDurationSeconds);
      }

      this.lastRpcDuration.set(key, value);
    }

    // RPC 错误
    const rpcErrors = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}rpc:errors`,
    );
    for (const [key, valueStr] of Object.entries(rpcErrors)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastRpcErrors.get(key) || 0;
      const delta = value - lastValue;

      if (delta > 0) {
        const parts = key.split(':');
        const method = parts[0];
        const module = parts[1];
        const errorType = parts[2];
        this.rpcErrorTotal.inc(
          { method, module, error_type: errorType },
          delta,
        );
      }

      this.lastRpcErrors.set(key, value);
    }
  }

  /**
   * 收集 LLM 指标
   */
  private async collectLlmMetrics(): Promise<void> {
    // LLM 调用计数
    const llmCalls = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}llm:calls`,
    );
    for (const [key, valueStr] of Object.entries(llmCalls)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastLlmCalls.get(key) || 0;
      const delta = value - lastValue;

      if (delta > 0) {
        const [provider, model, phase] = key.split(':');
        this.llmCallTotal.inc({ provider, model, phase }, delta);
      }

      this.lastLlmCalls.set(key, value);
    }

    // LLM Token - Prompt
    const llmTokensPrompt = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}llm:tokens:prompt`,
    );
    for (const [provider, valueStr] of Object.entries(llmTokensPrompt)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastLlmTokensPrompt.get(provider) || 0;
      const delta = value - lastValue;

      if (delta > 0) {
        this.llmTokensTotal.inc({ provider, type: 'prompt' }, delta);
      }

      this.lastLlmTokensPrompt.set(provider, value);
    }

    // LLM Token - Completion
    const llmTokensCompletion = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}llm:tokens:completion`,
    );
    for (const [provider, valueStr] of Object.entries(llmTokensCompletion)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastLlmTokensCompletion.get(provider) || 0;
      const delta = value - lastValue;

      if (delta > 0) {
        this.llmTokensTotal.inc({ provider, type: 'completion' }, delta);
      }

      this.lastLlmTokensCompletion.set(provider, value);
    }

    // LLM 成本
    const llmCost = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}llm:cost`,
    );
    for (const [provider, valueStr] of Object.entries(llmCost)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastLlmCost.get(provider) || 0;
      const delta = value - lastValue;

      if (delta > 0) {
        this.llmCostTotal.inc({ provider }, delta);
      }

      this.lastLlmCost.set(provider, value);
    }
  }

  /**
   * 收集 Turnkey 指标
   */
  private async collectTurnkeyMetrics(): Promise<void> {
    // Turnkey 调用计数
    const turnkeyCalls = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}turnkey:calls`,
    );
    for (const [key, valueStr] of Object.entries(turnkeyCalls)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastTurnkeyCalls.get(key) || 0;
      const delta = value - lastValue;

      if (delta > 0) {
        const [operation, success] = key.split(':');
        this.turnkeyCallTotal.inc({ operation, success }, delta);
      }

      this.lastTurnkeyCalls.set(key, value);
    }

    // Turnkey 延迟
    const turnkeyDuration = await this.redis!.hgetall(
      `${REDIS_METRICS_PREFIX}turnkey:duration`,
    );
    for (const [operation, valueStr] of Object.entries(turnkeyDuration)) {
      const value = parseFloat(valueStr);
      const lastValue = this.lastTurnkeyDuration.get(operation) || 0;
      const deltaMs = value - lastValue;

      if (deltaMs > 0) {
        // 估算平均延迟
        const callsKeys = Object.keys(turnkeyCalls).filter((k) =>
          k.startsWith(operation),
        );
        let totalCalls = 0;
        for (const ck of callsKeys) {
          const cv = parseFloat(turnkeyCalls[ck] || '0');
          const lastCv = this.lastTurnkeyCalls.get(ck) || 0;
          totalCalls += cv - lastCv;
        }
        const avgDurationSeconds =
          totalCalls > 0 ? deltaMs / totalCalls / 1000 : deltaMs / 1000;
        this.turnkeyCallDuration.observe({ operation }, avgDurationSeconds);
      }

      this.lastTurnkeyDuration.set(operation, value);
    }
  }
}
