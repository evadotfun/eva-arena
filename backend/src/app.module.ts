import { createKeyv } from '@keyv/redis';
import { BullModule } from '@nestjs/bullmq';
import { CacheModule } from '@nestjs/cache-manager';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';

import { AgentModule } from './agent/agent.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { JwtAuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import {
  MetricsInterceptor,
  TransformInterceptor,
} from './common/interceptors';
import { LoggingMiddleware } from './common/logging.middleware';
import configuration from './config';
import { DatabaseModule } from './database/database.module';
import { EvaProgramModule } from './eva-program/eva-program.module';
import { GeckoTerminalModule } from './gecko-terminal/gecko-terminal.module';
import { HealthModule } from './health/health.module';
import { MetricsModule } from './metrics';
// IpfsModule 暂时禁用 - 未使用 IPFS 上传功能
// import { IpfsModule } from './ipfs/ipfs.module';
// UserModule 暂时禁用 - Token schema 不匹配
// import { UserModule } from './user/user.module';
import { OpenClawModule } from './openclaw/openclaw.module';
import { PriceModule } from './price/price.module';
import { RealtimeModule } from './realtime';
import { parseRedisUrl, RedisModule } from './redis';
import { TrenchModule } from './trench/trench.module';
import { TurnkeyModule } from './turnkey';
import { WalletModule } from './wallet/wallet.module';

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
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => {
        const redisUrl = config.get<string>('redis.url');
        if (!redisUrl) {
          throw new Error('Redis URL is not defined');
        }
        const options = parseRedisUrl(redisUrl, {
          connectTimeout: 5000,
          lazyConnect: true,
          maxRetriesPerRequest: 3,
          enableReadyCheck: false,
        });
        return {
          connection: options,
        };
      },
      inject: [ConfigService],
    }),
    ScheduleModule.forRoot(),
    RedisModule, // 全局 Redis 模块，提供分布式锁等功能
    AuthModule,
    RealtimeModule,
    DatabaseModule,
    // IpfsModule, // 暂时禁用 - 未使用 IPFS 上传功能
    PriceModule,
    // UserModule, // 暂时禁用 - Token schema 不匹配
    GeckoTerminalModule,
    HealthModule,
    MetricsModule, // 提供 MetricsService，供 MetricsInterceptor 等使用
    WalletModule,
    AgentModule,
    EvaProgramModule, // Admin 接口，定时任务默认禁用（Worker 中设置 EVA_PROGRAM_ENABLE_CRON=true 启用）
    TrenchModule,
    TurnkeyModule, // Turnkey 钱包服务
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: MetricsInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LoggingMiddleware).forRoutes('*');
  }
}
