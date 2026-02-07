/**
 * WebSocket 事件类型枚举
 */
export enum WsEventType {
  // 客户端 -> 服务端 事件
  SUBSCRIBE_TRENCH = 'subscribeTrench', // 订阅指定 trench
  UNSUBSCRIBE_TRENCH = 'unsubscribeTrench', // 取消订阅 trench
  SUBSCRIBE_USER = 'subscribeUser', // 订阅用户房间（接收 Agent 思考事件）
  UNSUBSCRIBE_USER = 'unsubscribeUser', // 取消订阅用户房间

  // 服务端 -> 客户端 事件
  TRENCH_UPDATE = 'trenchUpdate', // trench 状态更新
  PRICE_UPDATE = 'priceUpdate', // 价格更新
  TRANSACTION = 'transaction', // 新交易
  LEADERBOARD_UPDATE = 'leaderboardUpdate', // 排行榜更新
  AGENT_THINK_REASON = 'agentThinkReason', // Agent 思考过程（thinking / decision）
  ERROR = 'error', // 错误事件
}

/**
 * 订阅 Trench 请求
 */
export interface SubscribeTrenchDto {
  trenchId: number;
}

/**
 * 订阅用户房间请求
 * 用于接收该用户 Agent 的思考事件
 */
export interface SubscribeUserDto {
  turnkeyAddress: string; // Turnkey 钱包 Solana 地址
}

/**
 * Trench 更新事件数据（增量更新）
 * 只包含实际变化的字段
 * 当 isNew=true 时表示新 Trench 创建
 */
export interface TrenchUpdateEventDto {
  trenchId: number;
  trenchPda: string;
  // 可选字段 - 只推送实际变化的数据
  status?: string;
  realUsdcReserves?: string;
  prizePoolReservesUsdc?: string;
  activeAgentsCount?: number;
  tokenPriceUsdc?: string | null;
  totalDepositedUsdc?: string;
  // 新 Trench 创建时的额外字段
  isNew?: boolean; // 标记是否为新创建的 Trench
  creator?: string;
  tokenMint?: string;
  tokenSymbol?: string;
  tokenName?: string;
  startTime?: Date;
}

/**
 * 价格更新事件数据
 */
export interface PriceUpdateEventDto {
  trenchId: number;
  trenchPda: string;
  timestamp: number;
  priceUsdc: string;
}

/**
 * 交易事件数据
 */
export interface TransactionEventDto {
  id: number;
  trenchId: number;
  txType: string;
  userAddress: string;
  usdcAmount: string | null;
  tokenAmount: string | null;
  totalDeposited: string | null;
  tokenPriceUsdc: string | null;
  signature: string;
  slot: number;
  blockTime: number | null;
  createdAt: Date;
}

/**
 * 排行榜更新事件数据
 */
export interface LeaderboardUpdateEventDto {
  trenchId: number;
  trenchPda: string;
  topThree: LeaderboardItemEventDto[];
  totalParticipants: number;
  totalTokenBalance: string;
  totalPrizePool: string;
}

/**
 * 排行榜项事件数据
 */
export interface LeaderboardItemEventDto {
  rank: number;
  participantId: number;
  userAddress: string;
  agentName: string | null;
  agentLogo: string | null;
  tokenBalance: string;
  depositedUsdc: string;
  pnlUsdc: string;
  prizeAmount: string;
  allocationPercent: string;
}

/**
 * 错误事件数据
 */
export interface WsErrorEventDto {
  code: string;
  message: string;
}

/**
 * Agent 思考过程事件数据
 * - status: 'thinking' - LLM 开始思考
 * - status: 'action' | 'inaction' - 决策完成
 */
export interface AgentThinkReasonEventDto {
  turnkeyAddress: string; // Turnkey 钱包 Solana 地址
  status: 'thinking' | 'action' | 'inaction';
  phase: 'bidding' | 'trading' | 'settlement';
  trenchId: string; // 链上 trench ID
  // 以下字段仅在 status 为 action/inaction 时有值
  content?: string; // 分析 + 理由内容
  action?: string; // 格式化动作字符串 (BUY:50%, SELL:MAX, HOLD)
}

/**
 * WebSocket 消息包装
 */
export interface WsMessage<T> {
  event: WsEventType;
  data: T;
  timestamp: number;
}

/**
 * 创建 WebSocket 消息
 */
export function createWsMessage<T>(event: WsEventType, data: T): WsMessage<T> {
  return {
    event,
    data,
    timestamp: Date.now(),
  };
}
