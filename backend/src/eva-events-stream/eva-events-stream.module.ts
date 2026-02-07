import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../database/database.module';
import { EvaEventsHandlersModule } from '../eva-events-handlers';
import { PriceModule } from '../price/price.module';
import { RedisModule } from '../redis';
import { EvaEventsStreamService } from './eva-events-stream.service';

/**
 * EVA Events Stream Module
 *
 * WebSocket 订阅方式实时接收合约事件：
 * - 使用 logsSubscribe 订阅 EVA 合约日志
 * - 委托 EvaEventHandlersService 处理事件
 * - 处理完成后在 Redis 中标记签名，供 Scanner 去重
 */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    PriceModule,
    RedisModule,
    // 导入共享的事件处理模块
    EvaEventsHandlersModule,
  ],
  providers: [EvaEventsStreamService],
  exports: [EvaEventsStreamService],
})
export class EvaEventsStreamModule {}
