import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AgentWorkerModule } from './agent.module';

// 标记为 Agent Worker 进程类型
process.env.SERVICE_TYPE = 'worker-agent';

const logger = new Logger('EvaAgentWorker');

const bootstrap = async () => {
  logger.log('╔════════════════════════════════════════════════════════════╗');
  logger.log('║              EVA Agent Worker Service                      ║');
  logger.log('║  - AI Agent Auto Trading                                   ║');
  logger.log('║  - LLM Decision Making                                     ║');
  logger.log('║  - Strategy Execution                                      ║');
  logger.log('╚════════════════════════════════════════════════════════════╝');

  const worker = await NestFactory.createApplicationContext(AgentWorkerModule);

  try {
    await worker.init();
    logger.log('EVA Agent Worker started successfully.');
    logger.log('Services running:');
    logger.log('  ✓ EvaAgentService - AI agent auto trading decisions');
    logger.log('Press Ctrl+C to stop.');
  } catch (e) {
    logger.error(`Error initializing EVA Agent Worker: ${e.message}`);
    process.exit(1);
  }

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    logger.log('Shutting down EVA Agent Worker...');
    await worker.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.log('Shutting down EVA Agent Worker...');
    await worker.close();
    process.exit(0);
  });
};

bootstrap();

