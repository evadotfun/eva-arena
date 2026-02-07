import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { RedisModule } from '../redis/redis.module';
import { WalletModule } from '../wallet/wallet.module';
import { WalletStreamService } from './wallet-stream.service';

@Module({
  imports: [DatabaseModule, RedisModule, RealtimeModule, WalletModule],
  providers: [WalletStreamService],
  exports: [WalletStreamService],
})
export class WalletStreamModule {}
