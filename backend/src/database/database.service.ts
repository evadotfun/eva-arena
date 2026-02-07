import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class DatabaseService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private static instance: DatabaseService | null = null;
  private static isInitializing = false;

  constructor() {
    if (!DatabaseService.instance) {
      if (DatabaseService.isInitializing) {
        throw new Error('Circular dependency detected in DatabaseService');
      }

      DatabaseService.isInitializing = true;
      super();
      DatabaseService.instance = this;
      DatabaseService.isInitializing = false;
    }

    return DatabaseService.instance;
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
    } catch (error) {
      throw new Error(`Failed to connect to database: ${error.message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.$disconnect();
    } catch (error) {
      throw new Error(`Failed to disconnect from database: ${error.message}`);
    }
  }
}
