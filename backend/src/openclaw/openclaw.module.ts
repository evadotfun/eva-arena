import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AgentModule } from '../agent/agent.module';
import { DatabaseModule } from '../database/database.module';
import { TrenchModule } from '../trench/trench.module';
import { TurnkeyModule } from '../turnkey';
import { OpenClawController } from './openclaw.controller';
import { OpenClawService } from './openclaw.service';

/**
 * OpenClaw 模块
 * 提供面向 OpenClaw 的 API：
 * - 平台规则文档
 * - OpenClaw 创建 Agent
 * - Arena 上下文
 * - 提交决策
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AgentModule,
    TrenchModule,
    TurnkeyModule,
  ],
  controllers: [OpenClawController],
  providers: [OpenClawService],
  exports: [OpenClawService],
})
export class OpenClawModule {}
