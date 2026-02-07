import * as fs from 'fs';
import * as path from 'path';

export interface WalletState {
  last_usdc_balance: number;
  timestamp: number;
}

const STATE_DIR = './tmp';

/**
 * 获取指定 agent 的状态文件路径
 */
function getStateFilePath(agentId: string): string {
  return path.join(STATE_DIR, `eva_agent_state_${agentId}.json`);
}

/**
 * 确保状态目录存在
 */
function ensureStateDirExists(): void {
  if (!fs.existsSync(STATE_DIR)) {
    fs.mkdirSync(STATE_DIR, { recursive: true });
  }
}

export function calculateWalletContext(
  agentId: string, // agent 唯一标识符
  currentUsdcBalance: number, // USDC balance for trading
  tradingProfitLoss: number = 0, // Realized PnL from trades in the last cycle (in USDC)
): {
  recent_flow_type:
    | 'STABLE'
    | 'USER_DEPOSIT'
    | 'USER_WITHDRAWAL'
    | 'TRADING_PROFIT'
    | 'TRADING_LOSS';
  solvency_level: 'HIGH' | 'LOW' | 'CRITICAL';
  min_maintenance_sol: number; // SOL needed for gas fees
} {
  const min_maintenance_sol = 0.02; // SOL for gas fees
  let recent_flow_type:
    | 'STABLE'
    | 'USER_DEPOSIT'
    | 'USER_WITHDRAWAL'
    | 'TRADING_PROFIT'
    | 'TRADING_LOSS' = 'STABLE';

  const stateFilePath = getStateFilePath(agentId);

  // 1. Read previous state
  let lastUsdcBalance = currentUsdcBalance;
  try {
    if (fs.existsSync(stateFilePath)) {
      const data = fs.readFileSync(stateFilePath, 'utf-8');
      const state: WalletState = JSON.parse(data);
      lastUsdcBalance = state.last_usdc_balance;
    }
  } catch (error) {
    console.error(`[${agentId}] Failed to read agent state:`, error);
  }

  // 2. Calculate expected balance
  // Expected = Last + TradingPnL
  const expectedUsdc = lastUsdcBalance + tradingProfitLoss;
  const diff = currentUsdcBalance - expectedUsdc;

  const THRESHOLD = 0.05; // 0.05 USDC threshold to detect external transfers

  if (diff > THRESHOLD) {
    recent_flow_type = 'USER_DEPOSIT';
  } else if (diff < -THRESHOLD) {
    recent_flow_type = 'USER_WITHDRAWAL';
  } else if (tradingProfitLoss < -0.01) {
    recent_flow_type = 'TRADING_LOSS';
  } else if (tradingProfitLoss > 0.01) {
    recent_flow_type = 'TRADING_PROFIT';
  }

  // 3. Determine Solvency (based on USDC balance for trading)
  let solvency_level: 'HIGH' | 'LOW' | 'CRITICAL' = 'LOW';
  if (currentUsdcBalance < 0.1) {
    // Critical if less than 0.1 USDC
    solvency_level = 'CRITICAL';
  } else if (currentUsdcBalance >= 100) {
    // High if more than 100 USDC
    solvency_level = 'HIGH';
  }

  // 4. Save current state for next time
  try {
    ensureStateDirExists();
    const newState: WalletState = {
      last_usdc_balance: currentUsdcBalance,
      timestamp: Date.now(),
    };
    fs.writeFileSync(stateFilePath, JSON.stringify(newState, null, 2));
  } catch (error) {
    console.error(`[${agentId}] Failed to save agent state:`, error);
  }

  return {
    recent_flow_type,
    solvency_level,
    min_maintenance_sol,
  };
}
