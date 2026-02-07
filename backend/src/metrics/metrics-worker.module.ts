import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { MetricsAggregatorService } from './metrics-aggregator.service';

/**
 * Metrics Worker 模块（Worker 端使用）
 *
 * 精简版模块，只包含 MetricsAggregatorService：
 * - 不注册 Prometheus HTTP 端点
 * - 不包含 MetricsCollectorService（只有 API 需要）
 *
 * Worker 进程使用此模块，将指标发送到 Redis，
 * 由 API 进程的 MetricsCollectorService 收集并暴露给 Prometheus。
 */
@Module({
  imports: [ConfigModule],
  providers: [MetricsAggregatorService],
  exports: [MetricsAggregatorService],
})
export class MetricsWorkerModule {}
