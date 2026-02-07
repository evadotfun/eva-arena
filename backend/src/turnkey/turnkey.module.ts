import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../database/database.module';
import { MetricsWorkerModule } from '../metrics/metrics-worker.module';
import { TurnkeyService } from './turnkey.service';

/**
 * Turnkey 模块
 * 提供 Turnkey API 集成服务，用于为 Agent 创建钱包
 *
 * 指标收集策略：
 * - 导入 MetricsWorkerModule 确保 MetricsAggregatorService 始终可用
 * - TurnkeyService 优先使用 MetricsService（API 进程从 MetricsModule 获取）
 * - 如果 MetricsService 不可用，降级使用 MetricsAggregatorService（Worker 进程）
 *
 * 这样无论在 API 还是 Worker 进程中都能正确记录 Turnkey 指标
 */
@Global()
@Module({
  imports: [ConfigModule, DatabaseModule, MetricsWorkerModule],
  providers: [TurnkeyService],
  exports: [TurnkeyService],
})
export class TurnkeyModule {}
