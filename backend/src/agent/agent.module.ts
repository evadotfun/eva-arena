import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { SolanaRpcService } from '../common/service';
import { DatabaseModule } from '../database/database.module';
import { MetricsModule } from '../metrics/metrics.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { RedisModule } from '../redis';
import { S3Module } from '../s3';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { StrategyWizardService } from './strategy-wizard';

/**
 * Agent 模块
 *
 * 提供 Agent 管理的 API 接口：
 * - Agent CRUD 操作
 * - Agent 充值/提现
 * - Agent 交易历史查询
 * - 策略向导（生成策略 Prompt）
 *
 * 注意：AI 自动交易执行逻辑已迁移到 eva-agent 模块，
 * 在 Worker 进程中独立运行
 */
@Module({
  imports: [
    DatabaseModule,
    ConfigModule,
    RedisModule,
    S3Module,
    RealtimeModule,
    MetricsModule,
  ],
  controllers: [AgentController],
  providers: [AgentService, SolanaRpcService, StrategyWizardService],
  exports: [AgentService, SolanaRpcService],
})
export class AgentModule {}
