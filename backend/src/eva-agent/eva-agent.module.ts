import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../database/database.module';
import { EvaProgramModule } from '../eva-program/eva-program.module';
import { MetricsWorkerModule } from '../metrics/metrics-worker.module';
import { PriceModule } from '../price/price.module';
import { RealtimeModule } from '../realtime';
import { TurnkeyModule } from '../turnkey';
import { BalanceCacheModule } from './balance-cache';
import { EvaAgentService } from './eva-agent.service';
import { EvaluationModule } from './evaluation';

/**
 * EVA Agent Worker 模块
 *
 * 负责 AI 交易代理的自动执行逻辑：
 * - 大模型决策（LLM 调用）
 * - 策略思考和分析
 * - 自动交易执行
 * - LLM 评估（通过 EvaluationModule）
 *
 * 与主 API 服务中的 AgentModule 分离，独立在 Worker 进程中运行
 *
 * 使用 MetricsWorkerModule（精简版）：
 * - 只包含 MetricsAggregatorService，将指标发送到 Redis
 * - 不启动 Prometheus HTTP 端点
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    PriceModule,
    RealtimeModule,
    TurnkeyModule,
    EvaProgramModule,
    EvaluationModule,
    MetricsWorkerModule,
    BalanceCacheModule,
  ],
  providers: [EvaAgentService],
  exports: [EvaAgentService],
})
export class EvaAgentModule {}
