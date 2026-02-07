import { createKeyv } from '@keyv/redis';
import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';

import configuration from '../../config';
import { DatabaseModule } from '../../database/database.module';
import { EvaEventsScannerModule } from '../../eva-events-scanner/eva-events-scanner.module';
import { EvaProgramModule } from '../../eva-program/eva-program.module';
import { PriceModule } from '../../price/price.module';
import { RealtimeModule } from '../../realtime';
import { RedisModule } from '../../redis';
import { TurnkeyModule } from '../../turnkey';
import { WalletModule } from '../../wallet/wallet.module';

/**
 * EVA Scanner Worker Module (统一的 Scanner 服务)
 *
 * 为 Stream 提供扫描兜底：
 *
 * 1. EvaEventsScannerService: 合约事件扫描兜底，填补 Stream 丢失的事件
 * 2. EvaProgramService: Trench 生命周期管理（创建、finalize、closePool）
 * 3. WalletSyncService: 用户钱包交易同步兜底，补充 WalletStream 丢失的交易
 *
 * 配合 streams worker（eva-events-stream + wallet-stream）一起运行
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
    WalletModule, // 用户钱包同步服务（兜底 WalletStream）
    EvaEventsScannerModule,
    EvaProgramModule, // Trench 生命周期管理
  ],
})
export class EventsScannerWorkerModule {}
