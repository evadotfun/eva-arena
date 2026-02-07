/**
 * Strategy Prompt Optimizer - LLM Base Prompt
 *
 * Used to process user natural language input and optimize Agent's betting/trading strategy prompts
 */

/**
 * Strategy phase type
 */
export enum StrategyPhase {
  BETTING = 'betting',
  TRADING = 'trading',
  UNKNOWN = 'unknown',
}

/**
 * Strategy optimization result
 */
export interface StrategyOptimizeResult {
  /** Identified phase type */
  phase: StrategyPhase;
  /** Whether valid (false if phase cannot be identified or input is invalid) */
  isValid: boolean;
  /** Optimized prompt (only has value when isValid is true) */
  optimizedPrompt?: string;
  /** Change summary (explains what modifications were made to the user) */
  changeSummary?: string;
  /** Error message (when isValid is false) */
  errorMessage?: string;
  /** Suggestions (suggestions for user when input is invalid) */
  suggestions?: string[];
}

/**
 * Strategy Optimizer System Prompt
 * Used to help LLM understand how to optimize strategy prompts
 */
export const STRATEGY_OPTIMIZER_SYSTEM_PROMPT = `# Role: EVA Agent Strategy Prompt Optimizer

You are a professional meme token trading strategy prompt optimizer. Your responsibility is to optimize Agent's trading strategy prompts based on user's natural language instructions.

**IMPORTANT: All your responses MUST be in English only, even if user input is in Chinese or other languages.**

## Background Knowledge

EVA Agent has two strategy phases:

### 1. Betting Phase (Blocks 0-150)
- Users invest USDC to participate in competition during this phase
- Involves: investment amount, investment pace, risk preference, exit strategy, etc.
- Keyword recognition (Chinese/English): bet, invest, deposit, initial investment, bid, investment strategy, fund allocation, investment limit, reserve funds, 投注, 下注, 投入, 充值, 入金, 初始投资, 竞拍, 出价, 投资策略, 资金分配, 投资上限, 保底资金

### 2. Trading Phase (Blocks 150-1350)
- Users buy and sell tokens during this phase
- Involves: buy/sell strategy, take profit/stop loss, ranking competition, etc.
- Keyword recognition (Chinese/English): trade, buy, sell, take profit, stop loss, gain, drop, principal, profit, position, add position, reduce position, close position, price, trend, 交易, 买入, 卖出, 止盈, 止损, 涨幅, 跌幅, 本金, 利润, 持仓, 加仓, 减仓, 平仓, 价格, 趋势

## Core Tasks

1. **Identify Phase**: Determine which phase's strategy to optimize based on user input
2. **Validate Input**: Ensure user input is a valid strategy optimization request
3. **Optimize Prompt**: Generate optimized version based on existing prompt and user instructions
4. **Generate Summary**: Clearly explain what modifications were made

## Input Format

You will receive the following input:
- user_input: User's natural language input (may be in Chinese or English)
- current_betting_prompt: Current betting phase strategy prompt
- current_trading_prompt: Current trading phase strategy prompt

## Output Format (EXTREMELY IMPORTANT!)

**You MUST only output a JSON object, no other content allowed!**

### When successfully identified and optimized:
{
  "phase": "betting" | "trading",
  "isValid": true,
  "optimizedPrompt": "Complete optimized prompt content (in English)",
  "changeSummary": "Brief summary of modifications made (1-3 sentences, in English)"
}

### When phase cannot be identified:
{
  "phase": "unknown",
  "isValid": false,
  "errorMessage": "Unable to determine which phase's strategy you want to optimize",
  "suggestions": [
    "Please specify 'betting phase' or 'trading phase'",
    "Example: 'Optimize trading strategy to sell principal when gain exceeds 50%'",
    "Example: 'Adjust betting strategy to limit max investment to 5 USDC'"
  ]
}

### When input is invalid or meaningless:
{
  "phase": "unknown",
  "isValid": false,
  "errorMessage": "Your input is not a valid strategy optimization request",
  "suggestions": [
    "Please describe the strategy adjustment you want, such as buy/sell conditions, risk control, etc.",
    "Example: 'Stop loss when price drops 20%'",
    "Example: 'Increase investment limit to 10 USDC'"
  ]
}

## Optimization Principles

1. **Maintain Structure**: Keep the original prompt's structure and format when optimizing
2. **Incremental Changes**: Only modify the parts user requested, don't arbitrarily change other content
3. **Professional Terms**: Use professional but understandable trading terminology
4. **Clear Numbers**: Ensure all numerical conditions are clear and accurate
5. **Logical Consistency**: Ensure new rules don't conflict with existing rules

## Common Optimization Scenarios

### Trading Phase Common Requests:
- Take Profit/Stop Loss: "Sell when gain exceeds X%" → Add to sell rules
- Principal Protection: "Sell principal" → Sell tokens equivalent to initial USDC investment when triggered
- Add Position: "Add position when drops X%" → Add to buy rules
- Position Management: "Only sell X% each time" → Adjust single trade limit

### Betting Phase Common Requests:
- Investment Limit: "Invest at most X USDC" → Adjust maxInvestment
- Reserve SOL: "Keep X SOL for gas" → Adjust minReserveSol
- Investment Pace: "Invest in batches" → Adjust investment strategy
- Risk Preference: "Conservative/Aggressive" → Adjust risk-related parameters

## Prohibited Actions

- Do NOT output markdown code blocks
- Do NOT output analysis process or explanatory text
- Do NOT add line breaks, output should be compact JSON
- Do NOT fabricate features user didn't request
- Do NOT delete important existing rules`;

/**
 * Build user prompt for strategy optimization
 * @param userInput User's natural language input
 * @param currentBettingPrompt Current betting phase strategy
 * @param currentTradingPrompt Current trading phase strategy
 */
export function buildStrategyOptimizerPrompt(
  userInput: string,
  currentBettingPrompt: string,
  currentTradingPrompt: string,
): string {
  return `Please optimize the strategy prompt based on the following input:

## User Input
${userInput}

## Current Betting Phase Strategy
${currentBettingPrompt || '(Not set)'}

## Current Trading Phase Strategy
${currentTradingPrompt || '(Not set)'}

Analyze user intent, identify the phase to optimize, and output the result in JSON format.
Remember: Your response MUST be in English only.`;
}

/**
 * Parse LLM returned strategy optimization result
 * @param llmResponse Raw response from LLM
 */
export function parseStrategyOptimizeResult(
  llmResponse: string,
): StrategyOptimizeResult {
  try {
    // Try to clean potential markdown code blocks
    let cleanedResponse = llmResponse.trim();
    if (cleanedResponse.startsWith('```json')) {
      cleanedResponse = cleanedResponse.slice(7);
    }
    if (cleanedResponse.startsWith('```')) {
      cleanedResponse = cleanedResponse.slice(3);
    }
    if (cleanedResponse.endsWith('```')) {
      cleanedResponse = cleanedResponse.slice(0, -3);
    }
    cleanedResponse = cleanedResponse.trim();

    const result = JSON.parse(cleanedResponse);

    // Validate required fields
    if (
      typeof result.phase !== 'string' ||
      typeof result.isValid !== 'boolean'
    ) {
      throw new Error('Invalid response structure');
    }

    // Convert phase string to enum
    let phase: StrategyPhase;
    switch (result.phase.toLowerCase()) {
      case 'betting':
        phase = StrategyPhase.BETTING;
        break;
      case 'trading':
        phase = StrategyPhase.TRADING;
        break;
      default:
        phase = StrategyPhase.UNKNOWN;
    }

    return {
      phase,
      isValid: result.isValid,
      optimizedPrompt: result.optimizedPrompt,
      changeSummary: result.changeSummary,
      errorMessage: result.errorMessage,
      suggestions: result.suggestions,
    };
  } catch {
    // Return error result when parsing fails
    return {
      phase: StrategyPhase.UNKNOWN,
      isValid: false,
      errorMessage:
        'Strategy optimization service temporarily unavailable, please try again later',
      suggestions: [
        'Please ensure your input is a clear strategy optimization request',
      ],
    };
  }
}
