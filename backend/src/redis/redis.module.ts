import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { RedisService } from './redis.service';

/**
 * Redis 模块
 * 提供分布式锁等 Redis 功能
 * 使用 @Global() 使其成为全局模块，无需在每个模块中单独导入
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}

