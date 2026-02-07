import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { BalanceCacheService } from './balance-cache.service';

/**
 * 余额缓存模块
 *
 * 提供 WebSocket 订阅账户变化 + 本地缓存的余额查询服务，
 * 减少 getBalance RPC 调用。
 */
@Module({
  imports: [ConfigModule],
  providers: [BalanceCacheService],
  exports: [BalanceCacheService],
})
export class BalanceCacheModule {}
