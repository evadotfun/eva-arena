import * as anchor from '@coral-xyz/anchor';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SyncType } from '@prisma/client';
import { Connection, Logs, PublicKey } from '@solana/web3.js';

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

// Redis 缓存 key 前缀，用于标记已处理的签名
const SOLVED_SIGNATURE_PREFIX = 'eva:solved_sig:';
// 缓存过期时间（秒），与 bo-server 保持一致
const SOLVED_SIGNATURE_TTL = 120;

/**
 * EVA Events Stream Service
 * 使用 WebSocket 订阅 EVA 合约事件，实时接收并处理
 */
@Injectable()
export class EvaEventsStreamService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EvaEventsStreamService.name);
  private connection: Connection;
  private programId: PublicKey;
  private eventParser: anchor.EventParser;
  private subscriptionId: number | null = null;
  private slotSubscriptionId: number | null = null;
  private isRunning = false;
  private reconnectAttempts = 0;
  private lastSlotTime = Date.now();

  // Configuration
  private readonly MAX_RECONNECT_DELAY_S = 60;
  private readonly SLOT_TIMEOUT_MS = 30000; // 30 seconds without slot update = connection dead
  private readonly HEALTH_CHECK_INTERVAL_MS = 10000; // Check every 10 seconds

  private isReconnecting = false;
  private healthCheckTimer: NodeJS.Timeout | null = null;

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

    // WebSocket URL: 优先使用配置的 wsEndpoint，否则从 rpcUrl 推导
    const wsUrl =
      this.configService.get<string>('solana.wsEndpoint') ||
      this.configService.get<string>('SOLANA_WS_ENDPOINT') ||
      rpcUrl.replace('https://', 'wss://').replace('http://', 'ws://');

    this.connection = new Connection(rpcUrl, {
      wsEndpoint: wsUrl,
      commitment: 'confirmed',
    });

    this.programId = getProgramId();

    const coder = new anchor.BorshCoder(IDL as anchor.Idl);
    this.eventParser = new anchor.EventParser(this.programId, coder);

    this.logger.log(
      `EvaEventsStreamService initialized. Program ID: ${this.programId.toBase58()}`,
    );
    this.logger.log(`RPC URL: ${rpcUrl}`);
    this.logger.log(`WebSocket URL: ${wsUrl}`);

    // Initialize sync state
    await this.initializeSyncState();

    // Start the stream
    this.logger.log('Starting EVA Events Stream...');
    await this.startStream();
  }

  async onModuleDestroy() {
    this.logger.log('Shutting down EVA Events Stream...');
    await this.stopStream();
  }

  // ============== 同步状态管理 ==============

  private async initializeSyncState() {
    const state = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.EVA_STREAM, userId: null },
    });

    if (!state) {
      await this.prisma.blockSyncState.create({
        data: {
          type: SyncType.EVA_STREAM,
          userId: null,
          lastSyncedSlot: BigInt(0),
          lastSyncedSignature: null,
          syncStatus: 'idle',
          totalTxParsed: BigInt(0),
        },
      });
      this.logger.log('Initialized EVA_STREAM sync state.');
    } else {
      this.logger.log(
        `EVA_STREAM sync state found. Last slot: ${state.lastSyncedSlot}, Status: ${state.syncStatus}`,
      );
    }
  }

  private async updateSyncState(
    slot: bigint,
    signature: string,
    status: string,
  ) {
    await this.prisma.blockSyncState.updateMany({
      where: { type: SyncType.EVA_STREAM, userId: null },
      data: {
        lastSyncedSlot: slot,
        lastSyncedSignature: signature,
        syncStatus: status,
      },
    });
  }

  // ============== WebSocket 订阅 ==============

  async startStream() {
    if (this.isRunning) {
      this.logger.warn('Stream is already running');
      return;
    }

    this.isRunning = true;
    await this.connect();
    this.startHealthCheck();
  }

  async stopStream() {
    this.isRunning = false;
    this.stopHealthCheck();

    // Unsubscribe from logs
    if (this.subscriptionId !== null) {
      try {
        await this.connection.removeOnLogsListener(this.subscriptionId);
        this.logger.log('Unsubscribed from logs');
      } catch (error) {
        this.logger.warn(`Failed to unsubscribe: ${error.message}`);
      }
      this.subscriptionId = null;
    }

    // Unsubscribe from slot updates
    if (this.slotSubscriptionId !== null) {
      try {
        await this.connection.removeSlotChangeListener(this.slotSubscriptionId);
        this.logger.log('Unsubscribed from slot updates');
      } catch (error) {
        this.logger.warn(`Failed to unsubscribe from slots: ${error.message}`);
      }
      this.slotSubscriptionId = null;
    }

    await this.updateSyncState(BigInt(0), '', 'disconnected');
  }

  private async connect() {
    try {
      this.logger.log('Connecting to WebSocket and subscribing to logs...');

      await this.updateSyncState(BigInt(0), '', 'connecting');

      // Get the WebSocket endpoint
      const rpcUrl =
        this.configService.get<string>('solana.rpcEndpoint') ||
        this.configService.get<string>('SOLANA_RPC_ENDPOINT') ||
        'https://api.devnet.solana.com';

      const wsUrl =
        this.configService.get<string>('solana.wsEndpoint') ||
        this.configService.get<string>('SOLANA_WS_ENDPOINT') ||
        rpcUrl.replace('https://', 'wss://').replace('http://', 'ws://');

      // Create new connection with fresh WebSocket
      this.connection = new Connection(rpcUrl, {
        wsEndpoint: wsUrl,
        commitment: 'confirmed',
      });

      // Subscribe to program logs
      this.subscriptionId = this.connection.onLogs(
        this.programId,
        async (logs: Logs, ctx) => {
          await this.handleLogs(logs, ctx.slot);
        },
        'confirmed',
      );

      // Subscribe to slot updates as heartbeat mechanism
      // Slots are produced every ~400ms, so this acts as a reliable connection health indicator
      this.slotSubscriptionId = this.connection.onSlotChange(() => {
        this.lastSlotTime = Date.now();
      });

      // Monitor WebSocket connection state
      // @ts-expect-error - accessing internal _rpcWebSocket
      const rpcWebSocket = this.connection._rpcWebSocket;
      if (rpcWebSocket) {
        rpcWebSocket.on('close', () => {
          this.logger.warn('WebSocket connection closed');
          // Only schedule reconnect if not already reconnecting
          if (this.isRunning && !this.isReconnecting) {
            this.isReconnecting = true;
            this.scheduleReconnect();
          }
        });

        rpcWebSocket.on('error', (error: Error) => {
          this.logger.error(`WebSocket error: ${error.message}`);
        });
      }

      this.reconnectAttempts = 0;
      this.isReconnecting = false;
      this.lastSlotTime = Date.now();
      await this.updateSyncState(BigInt(0), '', 'connected');

      this.logger.log(
        `Successfully subscribed to program logs. Subscription ID: ${this.subscriptionId}`,
      );
      this.logger.log(
        `Slot heartbeat active. Subscription ID: ${this.slotSubscriptionId}`,
      );
    } catch (error) {
      this.logger.error(`Failed to connect: ${error.message}`);
      this.isReconnecting = false;
      await this.scheduleReconnect();
    }
  }

  private async scheduleReconnect() {
    if (!this.isRunning) return;

    this.reconnectAttempts++;
    const delay = Math.min(
      Math.pow(2, this.reconnectAttempts),
      this.MAX_RECONNECT_DELAY_S,
    );

    this.logger.log(
      `Reconnecting in ${delay} seconds (attempt ${this.reconnectAttempts})...`,
    );

    await this.updateSyncState(BigInt(0), '', 'reconnecting');

    setTimeout(async () => {
      if (this.isRunning) {
        await this.connect();
      }
    }, delay * 1000);
  }

  // ============== 健康检查（基于 Slot 心跳）==============

  private startHealthCheck() {
    this.healthCheckTimer = setInterval(() => {
      const timeSinceLastSlot = Date.now() - this.lastSlotTime;

      if (timeSinceLastSlot > this.SLOT_TIMEOUT_MS) {
        this.logger.warn(
          `No slot updates received for ${Math.round(timeSinceLastSlot / 1000)}s, connection may be dead. Reconnecting...`,
        );
        this.reconnect();
      }
    }, this.HEALTH_CHECK_INTERVAL_MS);
  }

  private stopHealthCheck() {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
  }

  private async reconnect() {
    // Prevent multiple simultaneous reconnect attempts
    if (this.isReconnecting) {
      this.logger.debug('Reconnect already in progress, skipping...');
      return;
    }

    this.isReconnecting = true;

    // Clean up existing subscriptions
    if (this.subscriptionId !== null) {
      try {
        await this.connection.removeOnLogsListener(this.subscriptionId);
      } catch (error) {
        this.logger.warn(`Failed to remove logs listener: ${error.message}`);
      }
      this.subscriptionId = null;
    }

    if (this.slotSubscriptionId !== null) {
      try {
        await this.connection.removeSlotChangeListener(this.slotSubscriptionId);
      } catch (error) {
        this.logger.warn(`Failed to remove slot listener: ${error.message}`);
      }
      this.slotSubscriptionId = null;
    }

    await this.scheduleReconnect();
  }

  // ============== 日志处理 ==============

  private async handleLogs(logs: Logs, slot: number) {
    const signature = logs.signature;

    // Skip the dummy signature
    if (
      signature ===
      '1111111111111111111111111111111111111111111111111111111111111111'
    ) {
      return;
    }

    // Skip failed transactions
    if (logs.err) {
      this.logger.warn(`Skipping failed transaction: ${signature}`);
      return;
    }

    try {
      // Parse events from logs
      const events = this.parseEventsFromLogs(logs.logs);

      if (events.length === 0) {
        return;
      }

      this.logger.log(
        `Received ${events.length} events from tx ${signature.slice(0, 16)}... (slot ${slot})`,
      );

      // Get price feed
      let priceFeed: PriceFeed | undefined;
      try {
        priceFeed = await this.priceService.getPrices();
      } catch (error) {
        this.logger.warn(`Failed to fetch price: ${error.message}`);
      }

      // Process events
      const txBatch: TransactionBatch = {
        signature,
        slot,
        blockTime: Math.floor(Date.now() / 1000), // Use current time as approximate
        events,
      };

      await this.prisma.$transaction(
        async (tx) => {
          await this.eventHandlers.processTransactionEvents(
            tx,
            txBatch,
            priceFeed,
          );
        },
        {
          maxWait: 10000,
          timeout: 30000,
        },
      );

      // Update sync state
      await this.updateSyncState(BigInt(slot), signature, 'connected');

      // 在 Redis 中标记该签名已处理，供 Scanner 去重
      await this.redisService.set(
        `${SOLVED_SIGNATURE_PREFIX}${signature}`,
        '1',
        SOLVED_SIGNATURE_TTL,
      );

      this.logger.log(
        `Successfully processed tx ${signature.slice(0, 16)}... (slot ${slot})`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to process logs for ${signature}: ${error.message}`,
      );
    }
  }

  private parseEventsFromLogs(logs: string[]): ParsedEvaEvent[] {
    const events: ParsedEvaEvent[] = [];

    try {
      const generator = this.eventParser.parseLogs(logs);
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
   * Get stream status
   */
  async getStreamStatus() {
    const state = await this.prisma.blockSyncState.findFirst({
      where: { type: SyncType.EVA_STREAM, userId: null },
    });

    const timeSinceLastSlot = Date.now() - this.lastSlotTime;

    return {
      ...state,
      isRunning: this.isRunning,
      subscriptionId: this.subscriptionId,
      slotSubscriptionId: this.slotSubscriptionId,
      reconnectAttempts: this.reconnectAttempts,
      lastSlotTime: new Date(this.lastSlotTime),
      timeSinceLastSlotMs: timeSinceLastSlot,
      connectionHealthy: timeSinceLastSlot < this.SLOT_TIMEOUT_MS,
    };
  }
}
