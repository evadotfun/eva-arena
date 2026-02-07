import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { Queue } from 'bullmq';
import { Public } from '@/common/decorators/public.decorators';

import { DatabaseService } from '../database/database.service';

@Controller('health')
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private db: DatabaseService,
    @InjectQueue('health-check') private queue: Queue,
  ) {}

  @Get()
  @Public()
  @HealthCheck()
  async check() {
    return this.health.check([
      async () => {
        try {
          const timeoutPromise = new Promise((_, reject) => {
            setTimeout(
              () => reject(new Error('Database query timeout after 5 seconds')),
              3000,
            );
          });

          const queryPromise = this.db.$queryRaw`SELECT 1`;
          await Promise.race([queryPromise, timeoutPromise]);

          return {
            prisma: {
              status: 'up',
            },
          };
        } catch (error) {
          return {
            prisma: {
              status: 'down',
              error: error.message,
            },
          };
        }
      },
      async () => {
        try {
          // Add timeout for Redis ping
          const timeoutPromise = new Promise((_, reject) => {
            setTimeout(
              () => reject(new Error('Redis ping timeout after 5 seconds')),
              3000,
            );
          });

          const client = await this.queue.client;
          const pingPromise = client.ping();
          await Promise.race([pingPromise, timeoutPromise]);

          return {
            redis: {
              status: 'up',
            },
          };
        } catch (error) {
          return {
            redis: {
              status: 'down',
              error: error.message,
            },
          };
        }
      },
    ]);
  }
}
