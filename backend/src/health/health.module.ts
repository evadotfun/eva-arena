import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { DatabaseModule } from '../database/database.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    TerminusModule,
    DatabaseModule,
    // Use the existing BullMQ configuration from AppModule
    // Only register the specific queue we need
    BullModule.registerQueue({
      name: 'health-check',
    }),
  ],
  controllers: [HealthController],
})
export class HealthModule {}
