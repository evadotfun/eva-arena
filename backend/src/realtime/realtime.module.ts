import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { EventBusService } from './event-bus.service';
import { TrenchCacheService } from './trench-cache.service';

/**
 * 实时通信模块
 *
 * 提供 Redis Pub/Sub 事件总线服务，用于跨进程通信
 * - Worker 进程发布事件
 * - API 进程订阅事件并推送 WebSocket
 *
 * 提供 Trench 实时数据缓存服务
 * - 使用 Redis Hash 存储 Trench 实时数据
 * - 支持实时更新和快速读取
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [EventBusService, TrenchCacheService],
  exports: [EventBusService, TrenchCacheService],
})
export class RealtimeModule {}
