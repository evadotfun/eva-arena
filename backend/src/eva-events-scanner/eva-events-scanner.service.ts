import * as anchor from '@coral-xyz/anchor';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SyncType } from '@prisma/client';
import {
  ConfirmedSignatureInfo,
  Connection,
  ParsedTransactionWithMeta,
  PublicKey,
} from '@solana/web3.js';

import { DatabaseService } from '../database/database.service';
import {
  EvaEventHandlersService,
  ParsedEvaEvent,
  TransactionBatch,
} from '../eva-events-handlers';
import { getProgramId } from '../eva-program/sdk';
import { IDL } from '../eva-program/sdk/IDL';
import { PriceFeed, PriceService } from '../price/price.service';
import { RedisService } from '../redis/redis.service';

// Redis 缓存 key 前缀，与 events-stream 保持一致
const SOLVED_SIGNATURE_PREFIX = 'eva:solved_sig:';

/**
 * EVA Events Scanner Service
 * 扫描兜底服务，周期性检查并处理遗漏的事件
 * 作为 Events Stream 的备份
 */
@Injectable()
export class EvaEventsScannerService implements OnModuleInit {
  private readonly logger = new Logger(EvaEventsScannerService.name);
  private connection: Connection;
  private programId: PublicKey;
  private eventParser: anchor.EventParser;
  private isRunning = false;

  // Configuration
  private readonly BATCH_SIZE = 50;
  private readonly TX_BATCH_SIZE = 20;
  private readonly SYNC_INTERVAL_MS = 3000; // 3 秒扫描一次（Stream 正常情况下能处理所有事件，Scanner 只是兜底）

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: DatabaseService,
    private readonly priceService: PriceService,
    private readonly eventHandlers: EvaEventHandlersService,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit() {
    const rpcUrl =
      this.configService.get<string>('solana.rpcEndpoint') ||
      this.configService.get<string>('SOLANA_RPC_ENDPOINT') ||
      'https://api.devnet.solana.com';

    this.connection = new Connection(rpcUrl, 'confirmed');
    this.programId = getProgramId();

    const coder = new anchor.BorshCoder(IDL as anchor.Idl);
    this.eventParser = new anchor.EventParser(this.programId, coder);

    this.logger.log(
      `EvaEventsScannerService initialized. Program ID: ${this.programId.toBase58()}`,
    );
    this.logger.log(`RPC URL: ${rpcUrl}`);
    this.logger.log(`Scan interval: ${this.SYNC_INTERVAL_MS}ms`);

    await this.initializeSyncState();

    this.logger.log('Starting EVA Events Scanner...');
    this.startScanLoop();
  }

  // 合约部署签名 (用作首次启动的起点)
  // 如果为 null，会从最新交易开始扫描
  private readonly DEPLOY_SIGNATURE: string | null = null;

  // ============== 同步状态管理 ==============

  private async initializeSyncState() {
    const state = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.EVA_SCANNER, userId: null },
    });

    if (!state) {
      // 首次启动：使用部署签名作为起点，或者获取最新签名
      const initialSignature = await this.getInitialSignature();

      await this.prisma.blockSyncState.create({
        data: {
          type: SyncType.EVA_SCANNER,
          userId: null,
          lastSyncedSlot: BigInt(0),
          lastSyncedSignature: initialSignature,
          syncStatus: 'idle',
          totalTxParsed: BigInt(0),
        },
      });
      this.logger.log(
        `Initialized EVA_SCANNER sync state. Starting from: ${initialSignature?.slice(0, 16) || 'latest'}...`,
      );
    } else if (state.lastSyncedSignature) {
      this.logger.log(
        `EVA_SCANNER sync state found. Will continue from signature: ${state.lastSyncedSignature.slice(0, 16)}... (slot ${state.lastSyncedSlot})`,
      );
    } else {
      // 如果有状态但没有签名，获取最新签名作为起点
      const initialSignature = await this.getInitialSignature();
      if (initialSignature) {
        await this.prisma.blockSyncState.updateMany({
          where: { type: SyncType.EVA_SCANNER, userId: null },
          data: { lastSyncedSignature: initialSignature },
        });
        this.logger.log(
          `EVA_SCANNER sync state updated. Starting from: ${initialSignature.slice(0, 16)}...`,
        );
      }
    }
  }

  /**
   * 获取初始签名
   * 优先使用配置的部署签名，否则获取最新的程序交易签名
   */
  private async getInitialSignature(): Promise<string | null> {
    // 1. 优先使用配置的部署签名
    if (this.DEPLOY_SIGNATURE) {
      this.logger.log(
        `Using configured deploy signature: ${this.DEPLOY_SIGNATURE.slice(0, 16)}...`,
      );
      return this.DEPLOY_SIGNATURE;
    }

    // 2. 获取最新的程序交易签名作为起点
    try {
      const signatures = await this.connection.getSignaturesForAddress(
        this.programId,
        { limit: 1 },
      );
      if (signatures.length > 0) {
        this.logger.log(
          `Using latest program signature: ${signatures[0].signature.slice(0, 16)}...`,
        );
        return signatures[0].signature;
      }
    } catch (error) {
      this.logger.warn(`Failed to get latest signature: ${error.message}`);
    }

    return null;
  }

  // ============== 同步循环控制 ==============

  private startScanLoop() {
    this.isRunning = true;
    this.runScanLoop();
  }

  stopScanLoop() {
    this.isRunning = false;
    this.logger.log('Scan loop stopped');
  }

  private async runScanLoop() {
    while (this.isRunning) {
      try {
        const hasData = await this.performScan();
        if (!hasData) {
          await this.delay(this.SYNC_INTERVAL_MS);
        }
      } catch (error) {
        this.logger.error('Scan failed:', error);
        await this.delay(this.SYNC_INTERVAL_MS);
      }
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ============== 主扫描逻辑 ==============

  /**
   * 执行增量扫描
   * 优化：如果 Stream 正在运行，只扫描 Stream 未覆盖的区间
   */
  private async performScan(): Promise<boolean> {
    const state = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.EVA_SCANNER, userId: null },
    });

    if (!state) {
      this.logger.error('EVA_SCANNER sync state not initialized');
      return false;
    }

    const lastProcessedSignature = state.lastSyncedSignature;

    if (!lastProcessedSignature) {
      this.logger.warn(
        'No starting signature found, waiting for initialization...',
      );
      return false;
    }

    // 检查 Stream 的状态
    const streamState = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.EVA_STREAM, userId: null },
    });

    // 如果 Stream 正常运行且有进度，Scanner 可以减少重复扫描
    const streamSlot = streamState?.lastSyncedSlot || BigInt(0);
    const streamStatus = streamState?.syncStatus || 'unknown';
    const isStreamHealthy =
      streamStatus === 'connected' && streamSlot > BigInt(0);

    if (isStreamHealthy) {
      this.logger.debug(
        `Stream is healthy at slot ${streamSlot}, Scanner will skip slots already processed by Stream`,
      );
    }

    return this.performIncrementalScan(state, isStreamHealthy, streamSlot);
  }

  /**
   * 增量扫描：只扫描比 cursor (until) 更新的交易
   * 优化：如果 Stream 正常运行，跳过 Stream 已处理的 slot
   *
   * @param state Scanner 的同步状态
   * @param isStreamHealthy Stream 是否正常运行
   * @param streamSlot Stream 最后处理的 slot
   */
  private async performIncrementalScan(
    state: any,
    isStreamHealthy: boolean = false,
    streamSlot: bigint = BigInt(0),
  ): Promise<boolean> {
    const lastProcessedSignature = state.lastSyncedSignature;
    let beforeSignature: string | undefined;
    let totalProcessed = 0;
    let totalTxParsed = state.totalTxParsed;

    let newestSignatureToSave: string | null = null;
    let newestSlotToSave: bigint | null = null;

    while (true) {
      const { signatures, oldestSignature } = await this.fetchSignaturesBatch(
        lastProcessedSignature,
        beforeSignature,
      );

      if (signatures.length === 0) {
        if (totalProcessed === 0) {
          this.logger.debug('No new transactions found.');
        }
        break;
      }

      // 优化：如果 Stream 正常运行，过滤掉 Stream 已处理的 slot
      // Stream 处理的是实时数据，Scanner 只需要处理 Stream 之前的数据
      let filteredSignatures = signatures;
      if (isStreamHealthy && streamSlot > BigInt(0)) {
        filteredSignatures = signatures.filter(
          (sig) => BigInt(sig.slot) < streamSlot,
        );
        if (filteredSignatures.length < signatures.length) {
          this.logger.debug(
            `Filtered ${signatures.length - filteredSignatures.length} signatures already covered by Stream (slot >= ${streamSlot})`,
          );
        }
      }

      // 如果过滤后没有需要处理的签名，跳过本批次
      if (filteredSignatures.length === 0) {
        beforeSignature = oldestSignature;
        if (signatures.length < this.BATCH_SIZE) break;
        continue;
      }

      if (newestSignatureToSave === null) {
        newestSignatureToSave =
          filteredSignatures[filteredSignatures.length - 1].signature;
        newestSlotToSave = BigInt(
          filteredSignatures[filteredSignatures.length - 1].slot,
        );
      }

      const result = await this.processBatch(
        filteredSignatures,
        totalProcessed,
        totalTxParsed,
        newestSignatureToSave,
        newestSlotToSave!,
      );
      totalProcessed = result.totalProcessed;
      totalTxParsed = result.totalTxParsed;

      beforeSignature = oldestSignature;

      // 使用原始 signatures 判断是否还有更多数据
      if (signatures.length < this.BATCH_SIZE) break;
      if (totalProcessed > 10000) {
        this.logger.warn(
          'Reached 10000 transactions limit in single scan cycle',
        );
        break;
      }
    }

    if (totalProcessed > 0) {
      this.logger.log(`Scan completed. Total processed: ${totalProcessed}`);
      return true;
    }
    return false;
  }

  // ============== 批处理逻辑 ==============

  private async processBatch(
    signatures: ConfirmedSignatureInfo[],
    totalProcessed: number,
    totalTxParsed: bigint,
    overrideNewestSignature?: string,
    overrideNewestSlot?: bigint,
  ): Promise<{ totalProcessed: number; totalTxParsed: bigint }> {
    this.logger.log(
      `Processing batch of ${signatures.length} signatures (total so far: ${totalProcessed})`,
    );

    const parsedTxs: TransactionBatch[] = [];
    for (let i = 0; i < signatures.length; i += this.TX_BATCH_SIZE) {
      const batch = signatures.slice(i, i + this.TX_BATCH_SIZE);
      const parsed = await this.parseTransactionBatch(batch);
      parsedTxs.push(...parsed);
    }

    const newestSignature =
      overrideNewestSignature || signatures[signatures.length - 1].signature;
    const newestSlot =
      overrideNewestSlot || BigInt(signatures[signatures.length - 1].slot);

    let priceFeed: PriceFeed | undefined;
    try {
      priceFeed = await this.priceService.getPrices();
    } catch (error) {
      this.logger.warn(
        `Failed to fetch price, transactions saved without USD values: ${error.message}`,
      );
    }

    let successCount = 0;
    let failCount = 0;

    for (const parsedTx of parsedTxs) {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            await this.eventHandlers.processTransactionEvents(
              tx,
              parsedTx,
              priceFeed,
            );
          },
          {
            maxWait: 10000,
            timeout: 30000,
          },
        );
        successCount++;
      } catch (error) {
        failCount++;
        this.logger.warn(
          `Failed to process tx ${parsedTx.signature.slice(0, 16)}... (slot ${parsedTx.slot}): ${error.message}`,
        );
      }
    }

    await this.prisma.blockSyncState.updateMany({
      where: { type: SyncType.EVA_SCANNER, userId: null },
      data: {
        lastSyncedSlot: newestSlot,
        lastSyncedSignature: newestSignature,
        totalTxParsed: totalTxParsed + BigInt(successCount),
        syncStatus: 'idle',
      },
    });

    this.logger.log(
      `Batch committed. Success: ${successCount}, Failed: ${failCount}. Newest slot: ${newestSlot}`,
    );

    return {
      totalProcessed: totalProcessed + successCount,
      totalTxParsed: totalTxParsed + BigInt(successCount),
    };
  }

  private async fetchSignaturesBatch(
    untilSignature: string | null,
    beforeSignature?: string,
  ): Promise<{
    signatures: ConfirmedSignatureInfo[];
    oldestSignature: string | undefined;
  }> {
    const options: any = {
      limit: this.BATCH_SIZE,
    };

    if (untilSignature) {
      options.until = untilSignature;
    }

    if (beforeSignature) {
      options.before = beforeSignature;
    }

    const signatures = await this.connection.getSignaturesForAddress(
      this.programId,
      options,
    );

    const oldestSignature =
      signatures.length > 0
        ? signatures[signatures.length - 1].signature
        : undefined;

    return {
      signatures: signatures.sort((a, b) => a.slot - b.slot),
      oldestSignature,
    };
  }

  private async parseTransactionBatch(
    signatures: ConfirmedSignatureInfo[],
  ): Promise<TransactionBatch[]> {
    const results: TransactionBatch[] = [];

    // 第一层过滤：Redis 缓存（快速过滤 Stream 已处理的签名）
    let signaturesAfterCache = signatures;
    if (this.redisService.isRedisConnected()) {
      const cacheChecks = await Promise.all(
        signatures.map(async (sig) => {
          const cached = await this.redisService.get(
            `${SOLVED_SIGNATURE_PREFIX}${sig.signature}`,
          );
          return { sig, cached: cached !== null };
        }),
      );

      const cachedCount = cacheChecks.filter((c) => c.cached).length;
      if (cachedCount > 0) {
        this.logger.debug(
          `Skipping ${cachedCount} signatures already processed by Stream (Redis cache)`,
        );
      }

      signaturesAfterCache = cacheChecks
        .filter((c) => !c.cached)
        .map((c) => c.sig);

      if (signaturesAfterCache.length === 0) {
        return results;
      }
    }

    // 第二层过滤：数据库（确保不重复入库）
    const signatureStrings = signaturesAfterCache.map((s) => s.signature);
    const existingEvents = await this.prisma.eventLog.findMany({
      where: { txHash: { in: signatureStrings } },
      select: { txHash: true },
      distinct: ['txHash'],
    });
    const processedSignatures = new Set(existingEvents.map((e) => e.txHash));

    // 过滤出未处理的签名
    const unprocessedSignatures = signaturesAfterCache.filter(
      (sig) => !processedSignatures.has(sig.signature),
    );

    if (unprocessedSignatures.length < signaturesAfterCache.length) {
      this.logger.debug(
        `Skipping ${signaturesAfterCache.length - unprocessedSignatures.length} already processed signatures (DB check)`,
      );
    }

    if (unprocessedSignatures.length === 0) {
      return results;
    }

    // 只对未处理的签名调用 getParsedTransaction
    const txPromises = unprocessedSignatures.map(async (sig) => {
      try {
        const tx = await this.connection.getParsedTransaction(sig.signature, {
          maxSupportedTransactionVersion: 0,
        });
        return { sig, tx };
      } catch (error) {
        this.logger.warn(
          `Failed to fetch tx ${sig.signature}: ${error.message}`,
        );
        return null;
      }
    });

    const transactions = await Promise.all(txPromises);

    for (const result of transactions) {
      if (!result || !result.tx) continue;

      const { sig, tx } = result;

      const events = this.parseEventsFromTransaction(tx);

      if (events.length > 0) {
        results.push({
          signature: sig.signature,
          slot: sig.slot,
          blockTime: sig.blockTime,
          events,
        });
      }
    }

    return results;
  }

  private parseEventsFromTransaction(
    tx: ParsedTransactionWithMeta,
  ): ParsedEvaEvent[] {
    const events: ParsedEvaEvent[] = [];

    if (!tx.meta?.logMessages) return events;

    try {
      const generator = this.eventParser.parseLogs(tx.meta.logMessages);
      for (const event of generator) {
        events.push({
          name: event.name,
          data: event.data,
        });
      }
    } catch (error) {
      this.logger.debug(`Failed to parse events: ${error.message}`);
    }

    return events;
  }

  // ============== 公开 API ==============

  /**
   * Get scanner status
   */
  async getScannerStatus() {
    const state = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.EVA_SCANNER, userId: null },
    });

    const currentSlot = await this.connection.getSlot();

    return {
      ...state,
      currentChainSlot: currentSlot,
      isRunning: this.isRunning,
      hasStartingPoint: !!state?.lastSyncedSignature,
    };
  }

  /**
   * Manual sync from a specific signature
   */
  async syncFromSignature(signature: string) {
    this.logger.log(`Setting scan starting point to signature: ${signature}`);

    try {
      const tx = await this.connection.getParsedTransaction(signature, {
        maxSupportedTransactionVersion: 0,
      });
      if (!tx) {
        throw new Error(`Transaction ${signature} not found`);
      }

      await this.prisma.blockSyncState.updateMany({
        where: { type: SyncType.EVA_SCANNER, userId: null },
        data: {
          lastSyncedSlot: BigInt(tx.slot),
          lastSyncedSignature: signature,
        },
      });

      this.logger.log(
        `Scan will continue from signature ${signature.slice(0, 16)}... (slot ${tx.slot})`,
      );
    } catch (error) {
      this.logger.error(`Failed to set scan point: ${error.message}`);
      throw error;
    }
  }
}
