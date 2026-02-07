import { CacheModule } from '@nestjs/cache-manager';
import { forwardRef, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../database/database.module';
import { EvaProgramModule } from '../eva-program/eva-program.module';
import { PriceModule } from '../price/price.module';
import { RealtimeModule } from '../realtime';
import { RedisModule } from '../redis';
import { EvaEventEmitterService } from './eva-event-emitter.service';
import { EvaEventHandlersService } from './eva-event-handlers.service';

/**
 * EVA Events Handlers Module
 *
 * 共享模块，提供事件处理相关的服务：
 * - EvaEventHandlersService: 处理各类链上事件并更新数据库
 * - EvaEventEmitterService: 通过 Redis EventBus 发布 WebSocket 事件
 *
 * 使用方：
 * - eva-events-stream: WebSocket 订阅方式接收事件
 * - eva-events-scanner: 扫描兜底服务
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    PriceModule,
    CacheModule.register(),
    RealtimeModule,
    RedisModule,
    forwardRef(() => EvaProgramModule),
  ],
  providers: [EvaEventEmitterService, EvaEventHandlersService],
  exports: [EvaEventHandlersService, EvaEventEmitterService],
})
export class EvaEventsHandlersModule {}
