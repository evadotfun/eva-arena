import { TransactionType } from '@prisma/client';

import { DatabaseService } from '../database/database.service';
import { PriceFeed } from '../price/price.service';

/**
 * Parsed EVA event structure
 */
export interface ParsedEvaEvent {
  name: string;
  data: any;
}

/**
 * Transaction batch for processing
 */
export interface TransactionBatch {
  signature: string;
  slot: number;
  blockTime: number | null;
  events: ParsedEvaEvent[];
}

/**
 * EVA Program Event Types Enum
 * 用于标识需要记录到 EventLog 的事件类型
 */
export enum EvaEventType {
  Initialize = 'InitializeEvent',
  CreateTrench = 'CreateTrenchEvent',
  Deposit = 'DepositEvent',
  Withdraw = 'WithdrawEvent',
  Buy = 'BuyEvent',
  Sell = 'SellEvent',
  ClaimTokens = 'ClaimTokensEvent',
  Finalize = 'FinalizeEvent',
  ClosePool = 'ClosePoolEvent',
  DistributePrize = 'DistributePrizeEvent',
}

/**
 * 需要记录到 EventLog 的事件类型列表
 */
export const EVENTS: Set<string> = new Set(Object.values(EvaEventType));

/**
 * Prisma transaction client type
 */
export type PrismaTransactionClient = Parameters<
  Parameters<DatabaseService['$transaction']>[0]
>[0];

/**
 * Price data structure
 */
export interface PriceData {
  tokenPriceUsdc: string | null;
}

/**
 * Transaction event data for WebSocket emission
 */
export interface TransactionEventData {
  id: number;
  txType: TransactionType | string;
  userAddress: string;
  usdcAmount: string | null;
  tokenAmount: string | null;
  totalDeposited: string | null;
  tokenPriceUsdc: string | null;
  signature: string;
  slot: bigint;
  blockTime: bigint | null;
  createdAt: Date;
}

/**
 * Event handler context - shared dependencies
 */
export interface EventHandlerContext {
  signature: string;
  slot: number;
  blockTime: number | null;
  logIndex: number;
  priceFeed?: PriceFeed;
}
