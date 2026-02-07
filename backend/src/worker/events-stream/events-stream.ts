import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { EventsStreamWorkerModule } from './events-stream.module';

// 标记为 Stream Worker 进程类型
// worker-stream: 不启动 Trench 生命周期管理（cron job）
process.env.SERVICE_TYPE = 'worker-stream';

const logger = new Logger('EvaStreamWorker');

const bootstrap = async () => {
  logger.log('╔════════════════════════════════════════════════════════════╗');
  logger.log('║           EVA Stream Worker Service (Unified)              ║');
  logger.log('╠════════════════════════════════════════════════════════════╣');
  logger.log('║  Contract Events (logsSubscribe):                          ║');
  logger.log('║    - Real-time Program Event Processing                    ║');
  logger.log('╠════════════════════════════════════════════════════════════╣');
  logger.log('║  Wallet Transactions (accountSubscribe):                   ║');
  logger.log('║    - Real-time Deposit/Withdraw Detection                  ║');
  logger.log('║    - Dynamic Subscription for New Wallets                  ║');
  logger.log('╠════════════════════════════════════════════════════════════╣');
  logger.log('║  Features: Automatic Reconnection, Shared Resources        ║');
  logger.log('╚════════════════════════════════════════════════════════════╝');

  const worker = await NestFactory.createApplicationContext(
    EventsStreamWorkerModule,
  );

  try {
    await worker.init();
    logger.log('EVA Stream Worker started successfully.');
    logger.log('Services running:');
    logger.log('  ✓ EvaEventsStreamService - Contract events via logsSubscribe');
    logger.log('  ✓ WalletStreamService - Wallet txs via accountSubscribe');
    logger.log('Press Ctrl+C to stop.');
  } catch (e) {
    logger.error(`Error initializing EVA Stream Worker: ${e.message}`);
    process.exit(1);
  }

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    logger.log('Shutting down EVA Stream Worker...');
    await worker.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.log('Shutting down EVA Stream Worker...');
    await worker.close();
    process.exit(0);
  });
};

bootstrap();
