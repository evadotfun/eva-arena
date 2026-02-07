import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { SolanaRpcService } from '../common/service';
import { DatabaseModule } from '../database/database.module';
import { MetricsModule } from '../metrics/metrics.module';
import { RedisModule } from '../redis/redis.module';
import { WalletSyncService } from './wallet-sync.service';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';

@Module({
  imports: [DatabaseModule, ConfigModule, RedisModule, MetricsModule],
  controllers: [WalletController],
  providers: [WalletService, WalletSyncService, SolanaRpcService],
  exports: [WalletService, WalletSyncService],
})
export class WalletModule {}
