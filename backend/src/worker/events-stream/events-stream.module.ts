import { createKeyv } from '@keyv/redis';
import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';

import configuration from '../../config';
import { DatabaseModule } from '../../database/database.module';
import { EvaEventsStreamModule } from '../../eva-events-stream/eva-events-stream.module';
import { PriceModule } from '../../price/price.module';
import { RealtimeModule } from '../../realtime';
import { RedisModule } from '../../redis';
import { TurnkeyModule } from '../../turnkey';
import { WalletStreamModule } from '../../wallet-stream/wallet-stream.module';

/**
 * EVA Stream Worker Module (统一的 Stream 服务)
 *
 * WebSocket 订阅方式实时接收事件：
 *
 * 1. EvaEventsStreamService - 合约事件流
 *    - 使用 logsSubscribe 订阅 EVA 合约日志
 *    - 实时解析并处理事件
 *
 * 2. WalletStreamService - 钱包充值提现流
 *    - 使用 accountSubscribe 订阅用户 Turnkey 钱包
 *    - 检测余额变化后解析交易
 *    - 动态添加新用户钱包订阅
 *
 * 共同特性：
 * - 自动重连机制
 * - 共享数据库连接池、Redis 连接等资源
 *
 * 注意：通过 SERVICE_TYPE=stream 控制，不会启动定时任务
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
    EvaEventsStreamModule,
    WalletStreamModule,
  ],
})
export class EventsStreamWorkerModule {}
