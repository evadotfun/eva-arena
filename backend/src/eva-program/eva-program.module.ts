import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../database/database.module';
import { EvaProgramController } from './eva-program.controller';
import { EvaProgramService } from './eva-program.service';

@Module({
  imports: [ConfigModule, DatabaseModule],
  controllers: [EvaProgramController],
  providers: [EvaProgramService],
  exports: [EvaProgramService],
})
export class EvaProgramModule {}
