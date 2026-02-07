import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module';
import { EvaProgramModule } from '../eva-program/eva-program.module';
import { PriceModule } from '../price/price.module';
import { RealtimeModule } from '../realtime';
import { TrenchController } from './trench.controller';
import { TrenchGateway } from './trench.gateway';
import { TrenchService } from './trench.service';

@Module({
  imports: [DatabaseModule, PriceModule, EvaProgramModule, RealtimeModule],
  controllers: [TrenchController],
  providers: [TrenchService, TrenchGateway],
  exports: [TrenchService, TrenchGateway],
})
export class TrenchModule {}
