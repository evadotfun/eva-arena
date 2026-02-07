import { createKeyv } from '@keyv/redis';
import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';

import configuration from '../../config';
import { DatabaseModule } from '../../database/database.module';
import { EvaAgentModule } from '../../eva-agent/eva-agent.module';
import { PriceModule } from '../../price/price.module';
import { RealtimeModule } from '../../realtime';
import { RedisModule } from '../../redis';
import { TurnkeyModule } from '../../turnkey';

/**
 * EVA Agent Worker Module
 *
 * 独立的 AI 交易代理 Worker 进程，负责：
 * - 大模型决策（LLM 调用）
 * - 策略思考和分析
 * - 自动交易执行
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    CacheModule.registerAsync({
      imports: [ConfigModule],
      isGlobal: true,
      useFactory: async (configService: ConfigService) => {
        const redisUrl = configService.get('redis.url');
        if (!redisUrl) {
          throw new Error('Redis URL is not configured');
        }
        return {
          store: createKeyv(redisUrl) as any,
        };
      },
      inject: [ConfigService],
    }),
    ScheduleModule.forRoot(),
    RedisModule,
    RealtimeModule,
    DatabaseModule,
    PriceModule,
    TurnkeyModule,
    EvaAgentModule, // AI 交易代理模块
  ],
})
export class AgentWorkerModule {}
