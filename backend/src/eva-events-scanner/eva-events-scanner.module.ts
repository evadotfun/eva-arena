import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../database/database.module';
import { EvaEventsHandlersModule } from '../eva-events-handlers';
import { PriceModule } from '../price/price.module';
import { RedisModule } from '../redis';
import { EvaEventsScannerService } from './eva-events-scanner.service';

/**
 * EVA Events Scanner Module
 *
 * 扫描兜底服务，周期性检查并处理遗漏的事件：
 * - 作为 Events Stream 的备份
 * - 委托 EvaEventHandlersService 处理事件
 * - 使用 Redis 缓存过滤已被 Stream 处理的签名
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
  providers: [EvaEventsScannerService],
  exports: [EvaEventsScannerService],
})
export class EvaEventsScannerModule {}
