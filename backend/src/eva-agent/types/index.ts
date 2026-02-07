import { Keypair, PublicKey } from '@solana/web3.js';

/**
 * 钱包类型枚举
 * - PLATFORM_BUILTIN: 平台内置钱包（硬编码 Keypair）
 * - USER_TURNKEY: 用户 Turnkey 钱包（通过 Turnkey API 签名）
 */
export enum WalletType {
  PLATFORM_BUILTIN = 'PLATFORM_BUILTIN',
  USER_TURNKEY = 'USER_TURNKEY',
}

/**
 * Agent 钱包接口
 * 抽象两种钱包类型的操作
 */
export interface AgentWallet {
  /** 钱包类型 */
  type: WalletType;
  /** Agent 名称 */
  name: string;
  /** 钱包公钥 */
  publicKey: PublicKey;
  /** PLATFORM_BUILTIN: Keypair */
  keypair?: Keypair;
  /** USER_TURNKEY: Turnkey 钱包地址（用于签名） */
  turnkeyAddress?: string;
  /** USER_TURNKEY: 数据库 Agent ID */
  agentId?: string;
  /** USER_TURNKEY: Agent 的 LLM 配置 */
  llmConfig?: {
    provider: string;
    model?: string;
    apiKey?: string;
    apiEndpoint?: string;
    temperature?: number;
    maxTokens?: number;
  };
  /** USER_TURNKEY: Agent 的策略 prompt (立即生效) */
  strategyPrompt?: {
    bettingStrategy: string;
    tradingStrategy: string;
  };
  /** USER_TURNKEY: 需要跳过的 Trench ID（Agent 刚激活时使用） */
  skipTrenchId?: bigint | null;
}

export interface AgentInputPayload {
  round_info: {
    round_id: string;
    phase: 'bidding' | 'trading' | 'settlement';
    blocks_remaining: number;
    participant_count: number; // Number of participants (agents) in current round
  };
  assets: {
    usdc_balance: number; // USDC balance (可用余额, USDC 单位)
    token_balance: number; // Token balance (持仓量, 原始值 / 10^6)
    invested_usdc: number; // USDC invested in this round (本轮投入)
    current_price: number; // Current token price in USDC (当前价格, USDC/Token)
    cost_price: number; // Average cost price (成本价, USDC/Token), 0 if no purchases
    round_pnl: number; // Round PnL in USDC (本轮盈亏)
    rank: number; // current rank, 0 means not participated
    estimated_reward: number; // estimated USDC reward
  };
  wallet_context: {
    recent_flow_type:
      | 'STABLE'
      | 'USER_DEPOSIT'
      | 'USER_WITHDRAWAL'
      | 'TRADING_PROFIT'
      | 'TRADING_LOSS';
    solvency_level: 'HIGH' | 'LOW' | 'CRITICAL';
    min_maintenance_sol: number; // SOL needed for gas fees, fixed at 0.02
  };
  strategic_intel: {
    price_trend: 'RISING' | 'FALLING' | 'STABLE';
    threat_level: 'HIGH' | 'MEDIUM' | 'LOW';
    cost_to_overtake_top3: number; // USDC needed to simulate buy
    is_profitable_to_snipe: boolean;
  };
}

export interface AgentDecision {
  current_strategy:
    | 'THE_WHALE'
    | 'THE_SNIPER'
    | 'THE_GATEKEEPER'
    | 'THE_SURFER'
    | 'THE_SURVIVOR';
  analysis: string;
  action: 'BUY' | 'SELL' | 'HOLD';
  amount: string; // Supports "MAX", "50%", or specific number
  reason: string;
}
