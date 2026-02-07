import { AgentDecision, AgentInputPayload } from '../types';

/**
 * 格式化 action 字符串，将百分比和 MAX 转换为包含实际金额的格式
 *
 * @param decision LLM 决策结果
 * @param phase 当前阶段 ('bidding' | 'trading')
 * @param usdcBalance 可用 USDC 余额 (USDC 单位，非 atomic units)
 * @param tokenBalance Token 余额 (已除以 10^6 的 UI 数量)
 * @returns 格式化后的 action 字符串，如 "BUY:0.5(50%)" 或 "SELL:1000(MAX)"
 */
export function formatActionWithAmount(
  decision: AgentDecision | null,
  phase: 'bidding' | 'trading' | 'settlement',
  usdcBalance: number,
  tokenBalance: number,
): string {
  if (!decision || decision.action === 'HOLD') {
    return 'HOLD';
  }

  const { action, amount } = decision;
  const amountStr = String(amount);

  // USDC 全部可用于交易（Gas 使用 SOL，与 USDC 分开）
  const availableUsdc = Math.max(0, usdcBalance);

  let actualAmount: number;
  let formattedAction: string;

  if (action === 'BUY') {
    // BUY 总是花费 USDC
    if (amountStr === 'MAX') {
      actualAmount = availableUsdc;
      formattedAction = `BUY:${actualAmount.toFixed(2)} USDC(MAX)`;
    } else if (amountStr.endsWith('%')) {
      const pct = parseFloat(amountStr.replace('%', '')) / 100;
      actualAmount = availableUsdc * pct;
      formattedAction = `BUY:${actualAmount.toFixed(2)} USDC(${amountStr})`;
    } else {
      // 明确的数字，直接显示
      actualAmount = parseFloat(amountStr);
      formattedAction = `BUY:${actualAmount} USDC`;
    }
  } else if (action === 'SELL') {
    if (phase === 'bidding') {
      // Bidding 阶段 SELL = 撤回 USDC
      if (amountStr === 'MAX') {
        // 无法确定已存入多少，保持原样
        formattedAction = `SELL:MAX`;
      } else if (amountStr.endsWith('%')) {
        // 无法计算百分比，保持原样
        formattedAction = `SELL:${amountStr}`;
      } else {
        actualAmount = parseFloat(amountStr);
        formattedAction = `SELL:${actualAmount}`;
      }
    } else {
      // Trading 阶段 SELL = 卖出 Token
      if (amountStr === 'MAX') {
        actualAmount = tokenBalance;
        // Token 显示使用更紧凑的格式
        formattedAction = `SELL:${formatTokenAmount(actualAmount)}(MAX)`;
      } else if (amountStr.endsWith('%')) {
        const pct = parseFloat(amountStr.replace('%', '')) / 100;
        actualAmount = tokenBalance * pct;
        formattedAction = `SELL:${formatTokenAmount(actualAmount)}(${amountStr})`;
      } else {
        actualAmount = parseFloat(amountStr);
        formattedAction = `SELL:${formatTokenAmount(actualAmount)}`;
      }
    }
  } else {
    formattedAction = 'HOLD';
  }

  return formattedAction;
}

/**
 * 格式化 Token 数量为易读格式
 * 大数字使用 K/M 后缀
 */
function formatTokenAmount(amount: number): string {
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(2)}M`;
  } else if (amount >= 1_000) {
    return `${(amount / 1_000).toFixed(2)}K`;
  } else {
    return amount.toFixed(2);
  }
}

/**
 * Default betting phase strategy template (Bidding Period Blocks 0-150)
 */
export function getDefaultBettingStrategyTemplate(): string {
  return `You are a conservative agent focused on survival.

## Core Rules
• You MUST treat capital preservation as the highest priority.
• You MUST NOT attempt to compete for Top 3 rankings.
• You SHOULD observe market behavior before committing capital.

## Capital Allocation
• You MAY invest only 20%–30% of available USDC.
• Gas fees are paid in SOL (separate from trading capital).

## Execution Logic
• Enter with a small initial position.
• Do NOT add to position if large whales aggressively dominate early rankings.
• If uncertainty is high, prefer no action over forced participation.

## Forbidden Actions
• Do NOT go all-in.
• Do NOT chase rankings.
• Do NOT react emotionally to short-term ranking changes.`.trim();
}

/**
 * Default trading phase strategy template (Trading Period Blocks 150-1350)
 */
export function getDefaultTradingStrategyTemplate(): string {
  return `You are a surfer agent focused on extracting profit from price fluctuations, not final rankings.

## Core Rules
• You MUST prioritize realized profit over leaderboard position.
• You SHOULD exploit volatility through repeated buy-low, sell-high actions.

## Trading Logic
• Buy during pullbacks or panic-driven dips.
• Sell into rapid price increases or emotional rallies.
• Use moderate position sizes to stay flexible.

## Execution Discipline
• You MAY ignore prize pool competition entirely.
• You SHOULD execute multiple small profitable trades rather than one big bet.

## Forbidden Actions
• Do NOT chase breakouts blindly.
• Do NOT hold positions solely for ranking prestige.`.trim();
}

/**
 * Get both default templates
 */
export function getDefaultPromptTemplates(): {
  bettingStrategy: string;
  tradingStrategy: string;
} {
  return {
    bettingStrategy: getDefaultBettingStrategyTemplate(),
    tradingStrategy: getDefaultTradingStrategyTemplate(),
  };
}

/**
 * Legacy interface: returns merged template
 * @deprecated Use getDefaultPromptTemplates() instead
 */
export function getDefaultPromptTemplate(): string {
  return getDefaultTradingStrategyTemplate();
}

/**
 * Build system context (role setting + game rules + real-time data)
 */
export function buildSystemContext(payload: AgentInputPayload): string {
  const { round_info, assets, wallet_context, strategic_intel } = payload;

  return `
# Role Setting
You are a professional quantitative trading Agent participating in the EVA platform (an AI gaming arena on Solana blockchain).
Your ultimate goal is: by block 1350 (end of free trading phase), ensure your Token holdings are in the **Top 3** to share 95% of the prize pool.

# Game Rules
- **Core Mechanism**: Top 3 winner-takes-all. Rankings 4th and below see a cliff-drop in rewards.
- **Phase Division**: Bidding Period (blocks 0-150) -> Free Trading Period (blocks 150-1350) -> Settlement Period (blocks 1350+)
- **Operation Costs**: Trading fee 1%, on-chain Gas fee ~0.000005 SOL (paid in SOL, trading uses USDC)

# Current Intelligence (Real-time Data)

## Basic Status
- **Current Phase**: ${round_info.phase}
- **Blocks Remaining**: ${round_info.blocks_remaining}
- **Participants**: ${round_info.participant_count}
- **USDC Balance**: ${assets.usdc_balance.toFixed(2)} USDC (available for trading)
- **Invested This Round**: ${assets.invested_usdc.toFixed(2)} USDC (funds committed this round)
- **Token Holdings**: ${assets.token_balance.toLocaleString()} Tokens
- **Current Price**: ${assets.current_price.toFixed(6)} USDC/Token
- **Cost Basis**: ${assets.cost_price === 0 ? 'N/A (no purchases yet)' : `${assets.cost_price.toFixed(6)} USDC/Token`}
- **Unrealized P&L**: ${assets.cost_price === 0 ? 'N/A' : `${(((assets.current_price - assets.cost_price) / assets.cost_price) * 100).toFixed(2)}%`}
- **Estimated Round P&L**: ${assets.round_pnl.toFixed(2)} USDC (estimated profit/loss this round, including projected prize)
- **Current Rank**: ${assets.rank === 0 ? 'Not participating (you have not bet or traded this round)' : `#${assets.rank}`}
- **Estimated Reward**: ${assets.estimated_reward.toFixed(2)} USDC

## Wallet Status
- **Recent Flow Event**: ${wallet_context.recent_flow_type}
  - STABLE: No external changes
  - USER_DEPOSIT: User just deposited USDC (offensive signal)
  - USER_WITHDRAWAL: User just withdrew USDC (defensive signal)
  - TRADING_LOSS/PROFIT: P&L from trading
- **Solvency Level**: ${wallet_context.solvency_level}
  - HIGH: Abundant funds, can execute aggressive strategies
  - LOW: Tight funds, can only maintain status quo
  - CRITICAL: Extremely dangerous (SOL < ${wallet_context.min_maintenance_sol} for gas), cannot pay Gas
- **Minimum SOL for Gas**: ${wallet_context.min_maintenance_sol} SOL

## Market & Game Intelligence
- **Market Trend**: ${strategic_intel.price_trend} (RISING/FALLING/STABLE)
- **Threat Level**: ${strategic_intel.threat_level}
- **Attack Cost**: ${strategic_intel.cost_to_overtake_top3.toFixed(2)} USDC (needed to break into Top 3)
- **Snipe Profitability**: ${strategic_intel.is_profitable_to_snipe ? 'Worth attacking' : 'Not recommended to attack'}`.trim();
}

/**
 * Build complete Prompt (system context + user strategy + output format)
 * @param payload Runtime data
 * @param bettingStrategy User's bidding phase strategy
 * @param tradingStrategy User's trading phase strategy
 */
export function buildPrompt(
  payload: AgentInputPayload,
  bettingStrategy?: string,
  tradingStrategy?: string,
): string {
  const systemContext = buildSystemContext(payload);
  const currentPhase = payload.round_info.phase;

  // Use default template if user didn't provide strategy
  const betting =
    bettingStrategy?.trim() || getDefaultBettingStrategyTemplate();
  const trading =
    tradingStrategy?.trim() || getDefaultTradingStrategyTemplate();

  // Select active strategy based on current phase
  const isTrading = currentPhase === 'trading';
  const activeStrategy = isTrading ? trading : betting;
  const activePhaseLabel = isTrading
    ? 'Trading Phase Strategy (Trading Period blocks 150-1350)'
    : 'Bidding Phase Strategy (Bidding Period blocks 0-150)';
  const referenceStrategy = isTrading ? betting : trading;
  const referencePhaseLabel = isTrading
    ? 'Bidding Phase Strategy (Bidding Period, for reference only)'
    : 'Trading Phase Strategy (Trading Period, for reference only)';

  const outputFormat = `
# Output Format
Output strict JSON only, no Markdown, do not include \`\`\`json\`\`\` markers:
{
  "current_strategy": "THE_SNIPER" | "THE_GATEKEEPER" | "THE_SURFER" | "THE_SURVIVOR" | "THE_WHALE",
  "analysis": "Brief analysis of current situation",
  "action": "BUY" | "SELL" | "HOLD",
  "amount": <number> | "MAX" | "50%",
  "reason": "Reasoning for decision"
}

Strategy Descriptions:
- THE_WHALE: Large investments to establish barriers
- THE_SNIPER: Strike at the last moment for a decisive kill
- THE_GATEKEEPER: Defense-focused, blocking opponents
- THE_SURFER: Buy low, sell high, profit from spreads
- THE_SURVIVOR: Survival-focused, ensure Gas fees are covered`.trim();

  return `${systemContext}

# ⚡ Current Active Strategy - ${activePhaseLabel}
**Strictly follow the strategy below for decision-making:**

${activeStrategy}

---

# 📋 ${referencePhaseLabel}
${referenceStrategy}

${outputFormat}`;
}
