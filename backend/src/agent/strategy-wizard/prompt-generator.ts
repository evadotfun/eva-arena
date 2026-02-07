import {
  GeneratePromptResponseDto,
  PromptAlternativeDto,
  WizardPhase,
} from '../dto/strategy-wizard.dto';
import { OPTION_LABELS } from './wizard-config';

type Answers = Record<string, string | string[]>;

/**
 * Get English label for an answer value
 */
function getLabel(questionId: string, value: string): string {
  const labels = OPTION_LABELS[questionId];
  if (labels && labels[value]) {
    return labels[value];
  }
  // If custom value, return directly
  return value;
}

/**
 * Get English labels for multi-choice answers
 */
function getMultiLabels(questionId: string, values: string | string[]): string {
  const arr = Array.isArray(values) ? values : [values];
  return arr.map((v) => getLabel(questionId, v)).join(', ');
}

/**
 * Generate Free Betting Phase Strategy Prompt
 */
export function generateBettingPrompt(
  answers: Answers,
  customValues?: Record<string, string>,
): GeneratePromptResponseDto {
  // Extract parameters
  const maxInvestment =
    answers.maxInvestment === 'custom' && customValues?.maxInvestment
      ? customValues.maxInvestment
      : (answers.maxInvestment as string);
  const minReserveSol = answers.minReserveSol as string;
  const allowWithdraw = answers.allowWithdraw as string;
  const investmentPace = answers.investmentPace as string;
  const riskPreference = answers.riskPreference as string;
  const primaryGoal = answers.primaryGoal as string;
  const referenceInfo = answers.referenceInfo as string[];
  const triggerTemplate = answers.triggerTemplate as string;
  const customTrigger = customValues?.triggerTemplate;

  // Generate summary
  const summary: Record<string, string> = {
    'Max Investment': `${maxInvestment} USDC`,
    'Min SOL Reserve': `${minReserveSol} SOL (for gas)`,
    'Withdrawal Strategy': getLabel('allowWithdraw', allowWithdraw),
    'Investment Pace': getLabel('investmentPace', investmentPace),
    'Risk Preference': getLabel('riskPreference', riskPreference),
    Goal: getLabel('primaryGoal', primaryGoal),
    'Key Reference Info': getMultiLabels('referenceInfo', referenceInfo),
    'Trigger Rule':
      triggerTemplate === 'custom' && customTrigger
        ? `Custom: ${customTrigger}`
        : getLabel('triggerTemplate', triggerTemplate),
  };

  // Generate Prompt
  const prompt = generateBettingPromptText({
    maxInvestment,
    minReserveSol,
    allowWithdraw,
    investmentPace,
    riskPreference,
    primaryGoal,
    referenceInfo,
    triggerTemplate,
    customTrigger,
  });

  // Generate explanation
  const explanation = generateBettingExplanation({
    maxInvestment,
    investmentPace,
    riskPreference,
    primaryGoal,
    triggerTemplate,
  });

  // If balanced risk preference, generate alternative versions
  const alternatives: PromptAlternativeDto[] = [];
  if (riskPreference === 'balanced') {
    // Conservative version
    alternatives.push({
      name: 'More Conservative Version',
      prompt: generateBettingPromptText({
        maxInvestment,
        minReserveSol,
        allowWithdraw,
        investmentPace,
        riskPreference: 'conservative',
        primaryGoal,
        referenceInfo,
        triggerTemplate,
        customTrigger,
      }),
    });
    // Aggressive version
    alternatives.push({
      name: 'More Aggressive Version',
      prompt: generateBettingPromptText({
        maxInvestment,
        minReserveSol,
        allowWithdraw,
        investmentPace,
        riskPreference: 'aggressive',
        primaryGoal,
        referenceInfo,
        triggerTemplate,
        customTrigger,
      }),
    });
  }

  return {
    prompt,
    summary,
    explanation,
    alternatives: alternatives.length > 0 ? alternatives : undefined,
  };
}

interface BettingParams {
  maxInvestment: string;
  minReserveSol: string;
  allowWithdraw: string;
  investmentPace: string;
  riskPreference: string;
  primaryGoal: string;
  referenceInfo: string[];
  triggerTemplate: string;
  customTrigger?: string;
}

function generateBettingPromptText(params: BettingParams): string {
  const {
    maxInvestment,
    minReserveSol,
    allowWithdraw,
    investmentPace,
    riskPreference,
    primaryGoal,
    referenceInfo,
    triggerTemplate,
    customTrigger,
  } = params;

  // Generate investment ratio suggestions based on risk preference
  const investRatios = {
    conservative: { high: '30%', low: '15%', critical: '0%' },
    balanced: { high: '50%', low: '30%', critical: '0%' },
    aggressive: { high: '70%', low: '50%', critical: '0%' },
  };
  const ratios = investRatios[riskPreference] || investRatios.balanced;

  // Generate specific strategy based on trigger rule
  let triggerStrategy = '';
  switch (triggerTemplate) {
    case 'endgame_boost':
      triggerStrategy = `- Near phase end (< 50 blocks remaining), if current share is not in Top 3, consider adding investment
- Investment amount: Calculate dynamically based on gap and available funds`;
      break;
    case 'lead_hold':
      triggerStrategy = `- If share is already leading (in Top 3), do not add investment
- Avoid overexposure risk, maintain existing advantage`;
      break;
    case 'behind_withdraw':
      triggerStrategy = `- If gap is too large (estimated unable to catch Top 3), withdraw promptly
- Withdrawal timing: When catch-up cost > 80% of available funds`;
      break;
    case 'steady_batch':
      triggerStrategy = `- Divide budget into 3 batches
- First batch (start): Invest 40%
- Second batch (mid): Invest 30%
- Third batch (near end): Invest remaining 30%`;
      break;
    case 'custom':
      triggerStrategy = customTrigger
        ? `- Custom rule: ${customTrigger}`
        : '- Execute according to user custom rules';
      break;
    default:
      triggerStrategy = '- Execute according to balanced strategy by default';
  }

  // Generate rules based on withdrawal strategy
  let withdrawStrategy = '';
  switch (allowWithdraw) {
    case 'allow':
      withdrawStrategy =
        '- Allow withdrawal at any time, adjust flexibly based on situation';
      break;
    case 'disallow':
      withdrawStrategy =
        '- Withdrawal prohibited, hold invested funds throughout';
      break;
    case 'conditional':
      withdrawStrategy =
        '- Only withdraw when the following conditions are met:\n  - Judged hopeless to enter Top 3\n  - Solvency drops to CRITICAL';
      break;
  }

  // Generate priority based on goal
  let goalStrategy = '';
  switch (primaryGoal) {
    case 'share_priority':
      goalStrategy =
        'Prioritize getting more initial token shares, even with larger investment';
      break;
    case 'risk_control':
      goalStrategy = 'Prioritize risk control, do not blindly chase shares';
      break;
    case 'reserve_usdc':
      goalStrategy =
        'Prioritize reserving flexible USDC, prepare for trading phase';
      break;
  }

  // Generate reference info list
  const refInfoMap: Record<string, string> = {
    blocks_remaining: 'Remaining blocks in current phase',
    usdc_balance: 'USDC balance and fund events (deposit/withdrawal/P&L)',
    competition: 'Competition intensity (total bets/opponent investments)',
    other: 'Other on-chain/market information',
  };
  const refInfoText = (referenceInfo || [])
    .map((k) => `- ${refInfoMap[k] || k}`)
    .join('\n');

  return `# Free Betting Phase Strategy (Bidding Period Blocks 0-150)

## Core Goal
${goalStrategy}

## Hard Constraints
- Maximum investment cap: ${maxInvestment} USDC
- Minimum SOL reserve: ${minReserveSol} SOL (for Gas fees)
- Risk preference: ${getLabel('riskPreference', riskPreference)}

## Investment Strategy

### When Funds are Sufficient (HIGH)
- Consider investing ${ratios.high} of available funds
- Adjust specific amount based on competition situation

### When Funds are Limited (LOW)
- Control investment within ${ratios.low}
- Stay observant, wait for better timing

### When Funds are Tight (CRITICAL)
- Prohibit betting, reserve Gas fees
- Consider withdrawing to preserve funds

## Withdrawal Strategy
${withdrawStrategy}

## Trigger Rules
${triggerStrategy}

## Decision Reference Information
${refInfoText}

## Investment Pace
${getLabel('investmentPace', investmentPace)} strategy:
${
  investmentPace === 'all_in'
    ? '- Invest full budget at start, seize the initiative'
    : investmentPace === 'batch'
      ? '- Invest in 2-3 batches, decide on additions after observing situation'
      : '- Wait until near phase end to act, avoid early uncertainty'
}

## Risk Control
- Always reserve at least ${minReserveSol} SOL for Gas fees
- Do not invest all USDC during bidding period, leave room for flexibility`.trim();
}

function generateBettingExplanation(params: {
  maxInvestment: string;
  investmentPace: string;
  riskPreference: string;
  primaryGoal: string;
  triggerTemplate: string;
}): string {
  const { maxInvestment, investmentPace, riskPreference, triggerTemplate } =
    params;

  const paceDesc =
    investmentPace === 'all_in'
      ? 'all-in at start'
      : investmentPace === 'batch'
        ? 'batch investment'
        : 'late investment';
  const riskDesc =
    riskPreference === 'conservative'
      ? 'conservative'
      : riskPreference === 'aggressive'
        ? 'aggressive'
        : 'balanced';
  const triggerDesc = getLabel('triggerTemplate', triggerTemplate);

  return `This strategy will use a ${riskDesc} style, investing up to ${maxInvestment} USDC in the free betting phase. Using "${paceDesc}" pace, and following "${triggerDesc}" rules to decide when to invest or withdraw.`;
}

/**
 * Generate Free Trading Phase Strategy Prompt
 */
export function generateTradingPrompt(
  answers: Answers,
  customValues?: Record<string, string>,
): GeneratePromptResponseDto {
  // Extract parameters
  const tradingGoal = answers.tradingGoal as string;
  const maxBuyAmount =
    answers.maxBuyAmount === 'custom' && customValues?.maxBuyAmount
      ? customValues.maxBuyAmount
      : (answers.maxBuyAmount as string);
  const maxSellPercent = answers.maxSellPercent as string;
  const minReserveSol = answers.minReserveSol as string;
  const riskPreference = answers.riskPreference as string;
  const tradingFrequency = (answers.tradingFrequency as string) || 'normal';
  const referenceInfo = answers.referenceInfo as string[];
  const switchCondition = answers.switchCondition as string;
  const triggerTemplate = answers.triggerTemplate as string;
  const endgameStrategy = answers.endgameStrategy as string;
  const customSwitch = customValues?.switchCondition;
  const customTrigger = customValues?.triggerTemplate;

  // Generate summary
  const summary: Record<string, string> = {
    'Goal Focus': getLabel('tradingGoal', tradingGoal),
    'Max Single Buy': `${maxBuyAmount} USDC`,
    'Max Single Sell': `${maxSellPercent}%`,
    'Min SOL Reserve': `${minReserveSol} SOL (for gas)`,
    'Risk Preference': getLabel('riskPreference', riskPreference),
    'Trading Frequency': getLabel('tradingFrequency', tradingFrequency),
    'Key Info': getMultiLabels('referenceInfo', referenceInfo),
    'Switch Condition':
      switchCondition === 'custom' && customSwitch
        ? `Custom: ${customSwitch}`
        : getLabel('switchCondition', switchCondition),
    'Trigger Rule':
      triggerTemplate === 'custom' && customTrigger
        ? `Custom: ${customTrigger}`
        : getLabel('triggerTemplate', triggerTemplate),
    'Endgame Strategy': getLabel('endgameStrategy', endgameStrategy),
  };

  // Generate Prompt
  const prompt = generateTradingPromptText({
    tradingGoal,
    maxBuyAmount,
    maxSellPercent,
    minReserveSol,
    riskPreference,
    tradingFrequency,
    referenceInfo,
    switchCondition,
    triggerTemplate,
    endgameStrategy,
    customSwitch,
    customTrigger,
  });

  // Generate explanation
  const explanation = generateTradingExplanation({
    tradingGoal,
    maxBuyAmount,
    riskPreference,
    triggerTemplate,
    endgameStrategy,
  });

  // If balanced risk preference, generate alternative versions
  const alternatives: PromptAlternativeDto[] = [];
  if (riskPreference === 'balanced') {
    alternatives.push({
      name: 'More Conservative Version',
      prompt: generateTradingPromptText({
        tradingGoal,
        maxBuyAmount,
        maxSellPercent,
        minReserveSol,
        riskPreference: 'conservative',
        tradingFrequency,
        referenceInfo,
        switchCondition,
        triggerTemplate,
        endgameStrategy,
        customSwitch,
        customTrigger,
      }),
    });
    alternatives.push({
      name: 'More Aggressive Version',
      prompt: generateTradingPromptText({
        tradingGoal,
        maxBuyAmount,
        maxSellPercent,
        minReserveSol,
        riskPreference: 'aggressive',
        tradingFrequency,
        referenceInfo,
        switchCondition,
        triggerTemplate,
        endgameStrategy,
        customSwitch,
        customTrigger,
      }),
    });
  }

  return {
    prompt,
    summary,
    explanation,
    alternatives: alternatives.length > 0 ? alternatives : undefined,
  };
}

interface TradingParams {
  tradingGoal: string;
  maxBuyAmount: string;
  maxSellPercent: string;
  minReserveSol: string;
  riskPreference: string;
  tradingFrequency: string;
  referenceInfo: string[];
  switchCondition: string;
  triggerTemplate: string;
  endgameStrategy: string;
  customSwitch?: string;
  customTrigger?: string;
}

function generateTradingPromptText(params: TradingParams): string {
  const {
    tradingGoal,
    maxBuyAmount,
    maxSellPercent,
    minReserveSol,
    riskPreference,
    tradingFrequency,
    referenceInfo,
    switchCondition,
    triggerTemplate,
    endgameStrategy,
    customSwitch,
    customTrigger,
  } = params;

  // Generate strategy based on trading goal
  let goalStrategy = '';
  switch (tradingGoal) {
    case 'rank_priority':
      goalStrategy =
        'Prioritize entering Top 3, rank goal higher than short-term P&L';
      break;
    case 'pnl_priority':
      goalStrategy = 'Prioritize stable profits, do not over-risk for rankings';
      break;
    case 'balanced':
      goalStrategy =
        'Switch flexibly based on situation, compete for rank early, stabilize profits later';
      break;
  }

  // Generate strategy based on trigger rule
  let triggerStrategy = '';
  switch (triggerTemplate) {
    case 'rush_top3':
      triggerStrategy = `- **Buy Trigger**: When cost to enter Top3 ≤ estimated reward, try to buy
- **Buy Amount**: Calculate based on cost gap and available funds, max not exceeding ${maxBuyAmount} USDC`;
      break;
    case 'defend_top3':
      triggerStrategy = `- **Add Position Trigger**: In Top3 and 4th catching up (gap < 10%), allow small position increase to defend
- **Add Amount**: Only to widen gap, single add not exceeding ${maxBuyAmount} USDC`;
      break;
    case 'trend_follow':
      triggerStrategy = `- **Buy Signal**: More active buying when price trend is RISING
- **Sell Signal**: Lean towards selling/waiting when price trend is FALLING
- **When STABLE**: Maintain current position`;
      break;
    case 'stop_profit_loss':
      triggerStrategy = `- **Take Profit**: Take profit in batches when floating profit > 30%
- **Stop Loss**: Consider stop loss when floating loss > 20%
- Sell ${maxSellPercent}% of position each execution`;
      break;
    case 'fee_sensitive':
      triggerStrategy = `- Only trade when expected profit > fees (1%) + slippage (about 1-2%)
- Avoid frequent small trades`;
      break;
    case 'custom':
      triggerStrategy = customTrigger
        ? `- Custom rule: ${customTrigger}`
        : '- Execute according to user custom rules';
      break;
    default:
      triggerStrategy = '- Trade based on market signals by default';
  }

  // Generate strategy based on switch condition
  let switchStrategy = '';
  switch (switchCondition) {
    case 'no_switch':
      switchStrategy =
        'Maintain the same trading style throughout, no switching';
      break;
    case 'endgame_conservative':
      switchStrategy =
        'Reduce turnover when < 100 blocks remaining, reduce risk exposure';
      break;
    case 'behind_attack':
      switchStrategy =
        'Only attack when outside Top3 and cost to enter is acceptable, otherwise conservative';
      break;
    case 'lead_defend':
      switchStrategy =
        'Add position to defend when in Top3 and at risk of being overtaken, build moat';
      break;
    case 'custom':
      switchStrategy = customSwitch
        ? `Custom: ${customSwitch}`
        : 'Switch based on user custom conditions';
      break;
  }

  // Generate based on endgame strategy
  let endgameText = '';
  switch (endgameStrategy) {
    case 'maintain_top3':
      endgameText =
        'Try to maintain Top3 rank, attack with additional position if necessary';
      break;
    case 'reduce_trading':
      endgameText =
        'Reduce trading, avoid losses from slippage and repeated transactions';
      break;
    case 'lock_profit':
      endgameText = 'Try to lock in profits, prioritize reducing drawdown risk';
      break;
  }

  // Generate reference info list
  const refInfoMap: Record<string, string> = {
    rank_reward: 'My rank and estimated reward (Top3/4th gap)',
    cost_to_top3: 'Cost to rush into Top3 (cost_to_overtake_top3)',
    price_trend: 'Price trend (RISING/FALLING/STABLE)',
    solvency: 'Fund events and solvency (solvency_level)',
    blocks_remaining: 'Remaining blocks (reduce risk near settlement)',
    other: 'Other on-chain/market information',
  };
  const refInfoText = (referenceInfo || [])
    .map((k) => `- ${refInfoMap[k] || k}`)
    .join('\n');

  // Generate advice based on trading frequency
  let frequencyAdvice = '';
  switch (tradingFrequency) {
    case 'restrained':
      frequencyAdvice =
        'Trade as little as possible, only act on strong signals';
      break;
    case 'normal':
      frequencyAdvice =
        'Trade when there are signals, maintain normal turnover';
      break;
    case 'active':
      frequencyAdvice =
        'Higher turnover, actively compete for rank/swing trade';
      break;
  }

  return `# Free Trading Phase Strategy (Trading Period Blocks 150-1350)

## Core Goal
${goalStrategy}

## Hard Constraints
- Max single buy: ${maxBuyAmount} USDC
- Max single sell: ${maxSellPercent}% of holdings
- Min SOL reserve: ${minReserveSol} SOL (for Gas fees)
- Risk preference: ${getLabel('riskPreference', riskPreference)}
- Trading frequency: ${frequencyAdvice}

## Ranking Strategy

### When in Top 3
- Maintain defensive posture, observe threats from behind
- When threat level increases, add position appropriately to block opponents
- Do not sell easily, unless funds are tight

### When Outside Top 3
- Look for low-price buying opportunities, accumulate tokens
- Sell appropriately at high prices to lock profits, accumulate USDC
- Watch cost to enter Top3, look for overtake opportunities

## Trigger Rules
${triggerStrategy}

## Attack/Defense Switching
${switchStrategy}

## Decision Reference Information
${refInfoText}

## Endgame Strategy (Blocks 1250-1350)
${endgameText}

## Buy Signals
- User just deposited (USER_DEPOSIT) - Firepower increased
- Price at low and rank outside Top 3
- Cost to enter Top3 is acceptable

## Sell Signals
- Solvency is CRITICAL, need to convert to Gas
- Price at high, can lock profits
- User withdrawal (USER_WITHDRAWAL) requires adjustment

## Hold Conditions
- Already in Top 3 and threat level is low
- Market trend unclear, wait for better timing`.trim();
}

function generateTradingExplanation(params: {
  tradingGoal: string;
  maxBuyAmount: string;
  riskPreference: string;
  triggerTemplate: string;
  endgameStrategy: string;
}): string {
  const { tradingGoal, maxBuyAmount, riskPreference, triggerTemplate } = params;

  const goalDesc = getLabel('tradingGoal', tradingGoal);
  const riskDesc = getLabel('riskPreference', riskPreference);
  const triggerDesc = getLabel('triggerTemplate', triggerTemplate);

  return `This strategy uses a "${goalDesc}" goal orientation, trading with a ${riskDesc} style. Max single buy is ${maxBuyAmount} USDC, following "${triggerDesc}" rules to decide trading timing.`;
}

/**
 * Generate Prompt based on phase and answers
 */
export function generatePrompt(
  phase: WizardPhase,
  answers: Answers,
  customValues?: Record<string, string>,
): GeneratePromptResponseDto {
  if (phase === WizardPhase.BETTING) {
    return generateBettingPrompt(answers, customValues);
  } else {
    return generateTradingPrompt(answers, customValues);
  }
}
