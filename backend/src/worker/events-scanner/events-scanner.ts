import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { EventsScannerWorkerModule } from './events-scanner.module';

// 标记为 Scanner Worker 进程类型
// worker-scanner: 包含 Trench 生命周期管理（cron job）
process.env.SERVICE_TYPE = 'worker-scanner';

const logger = new Logger('EvaScannerWorker');

const bootstrap = async () => {
  logger.log('╔════════════════════════════════════════════════════════════╗');
  logger.log('║           EVA Scanner Worker Service (Unified)             ║');
  logger.log('╠════════════════════════════════════════════════════════════╣');
  logger.log('║  Contract Events:                                          ║');
  logger.log('║    - Polling Backup for Events Stream                      ║');
  logger.log('║    - Trench Lifecycle Management                           ║');
  logger.log('╠════════════════════════════════════════════════════════════╣');
  logger.log('║  Wallet Transactions:                                      ║');
  logger.log('║    - Polling Backup for Wallet Stream                      ║');
  logger.log('║    - Deposit/Withdraw Sync (30s interval)                  ║');
  logger.log('╚════════════════════════════════════════════════════════════╝');

  const worker = await NestFactory.createApplicationContext(
    EventsScannerWorkerModule,
  );

  try {
    await worker.init();
    logger.log('EVA Scanner Worker started successfully.');
    logger.log('Services running:');
    logger.log('  ✓ EvaEventsScannerService - Contract event scanning');
    logger.log('  ✓ EvaProgramService - Trench lifecycle management');
    logger.log('  ✓ WalletSyncService - Wallet deposit/withdraw sync');
    logger.log('Press Ctrl+C to stop.');
  } catch (e) {
    logger.error(`Error initializing EVA Scanner Worker: ${e.message}`);
    process.exit(1);
  }

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    logger.log('Shutting down EVA Scanner Worker...');
    await worker.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.log('Shutting down EVA Scanner Worker...');
    await worker.close();
    process.exit(0);
  });
};

bootstrap();
