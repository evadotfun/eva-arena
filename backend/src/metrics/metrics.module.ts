import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrometheusModule } from '@willsoto/nestjs-prometheus';

import { MetricsAggregatorService } from './metrics-aggregator.service';
import { MetricsCollectorService } from './metrics-collector.service';
import {
  apiRequestDurationProvider,
  apiRequestTotalProvider,
  llmCallTotalProvider,
  llmCostTotalProvider,
  llmTokensTotalProvider,
  rpcCallDurationProvider,
  rpcCallTotalProvider,
  rpcErrorTotalProvider,
  turnkeyCallDurationProvider,
  turnkeyCallTotalProvider,
} from './metrics.providers';
import { MetricsService } from './metrics.service';

/**
 * Metrics 模块
 *
 * 提供 Prometheus 指标采集功能：
 * - API 请求指标（QPS、延迟、状态码分布）
 * - LLM 调用指标（调用次数、Token 用量、成本）
 * - Turnkey 调用指标（操作次数、成功率）
 * - RPC 调用指标（调用次数、延迟、错误率）
 *
 * 跨进程指标聚合：
 * - MetricsAggregatorService：Worker 端使用，将指标发送到 Redis
 * - MetricsCollectorService：API 端使用，从 Redis 读取并更新 Prometheus
 */
@Module({
  imports: [
    ConfigModule,
    PrometheusModule.register({
      path: '/metrics',
      defaultMetrics: {
        enabled: true,
      },
    }),
  ],
  providers: [
    MetricsService,
    MetricsAggregatorService,
    MetricsCollectorService,
    // API 指标
    apiRequestTotalProvider,
    apiRequestDurationProvider,
    // LLM 指标
    llmCallTotalProvider,
    llmTokensTotalProvider,
    llmCostTotalProvider,
    // Turnkey 指标
    turnkeyCallTotalProvider,
    turnkeyCallDurationProvider,
    // RPC 指标
    rpcCallTotalProvider,
    rpcCallDurationProvider,
    rpcErrorTotalProvider,
  ],
  exports: [MetricsService, MetricsAggregatorService],
})
export class MetricsModule {}
