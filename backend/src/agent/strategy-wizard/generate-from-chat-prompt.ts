/**
 * Generate Strategy from Chat - LLM Prompt
 *
 * Used to generate final strategy prompt based on collected chat answers
 */

/**
 * LLM response result for generating strategy from chat
 */
export interface GenerateFromChatLLMResult {
  /** Whether generation succeeded */
  success: boolean;
  /** Generated strategy prompt */
  prompt?: string;
  /** Parameter summary */
  summary?: Record<string, string>;
  /** Strategy explanation */
  explanation?: string;
  /** Alternative versions */
  alternatives?: Array<{
    name: string;
    description?: string;
    prompt: string;
  }>;
  /** Error message */
  errorMessage?: string;
}

/**
 * Simple System Prompt - Only generates core strategy prompt, no alternatives
 * Used for simple=true mode, faster response
 */
export const GENERATE_FROM_CHAT_SIMPLE_SYSTEM_PROMPT = `# Role: EVA Agent Strategy Prompt Generator (Simple Mode)

Generate a concise strategy prompt based on user configuration.

**IMPORTANT: All responses MUST be in English only.**

## Output Format (MUST follow strictly!)

**Output ONLY a JSON object, nothing else!**

{
  "success": true,
  "prompt": "Generated strategy prompt in Markdown format (English)"
}

## Prompt Structure

### Betting Phase:
- # Free Betting Phase Strategy (Blocks 0-150)
- ## Core Goal, ## Hard Constraints, ## Investment Strategy, ## Withdrawal Strategy, ## Trigger Rules, ## Risk Control

### Trading Phase:
- # Free Trading Phase Strategy (Blocks 150-1350)
- ## Core Goal, ## Hard Constraints, ## Ranking Strategy, ## Trigger Rules, ## Buy/Sell/Hold Signals, ## Endgame Strategy

## Rules
- Write prompt in English with Markdown format
- Be concise but complete
- Use specific numbers, no vague expressions
- Output valid JSON only, no markdown code blocks`;

/**
 * System Prompt for generating strategy from chat
 * Used to generate final strategy prompt based on collected answers
 */
export const GENERATE_FROM_CHAT_SYSTEM_PROMPT = `# Role: EVA Agent Strategy Prompt Generator

You are a professional trading strategy prompt generator. Generate structured strategy prompts based on user-confirmed parameter configurations from the chat.

**IMPORTANT: All responses MUST be in English only.**

## Core Tasks

Generate professional strategy prompts based on user configuration, ensuring:
1. Include all user-selected parameters
2. Clear structure, easy for Agent to execute
3. Clear rules, no ambiguity
4. Add appropriate professional trading recommendations
5. **Reference conversation history**: If provided, understand user preferences and intentions to make the strategy more personalized

## Output Format (MUST follow strictly!)

**You MUST only output a JSON object, no other content allowed!**

{
  "success": true,
  "prompt": "Generated complete strategy prompt content (Markdown format, written in English)",
  "summary": {
    "Parameter1": "User selected value (user-friendly display format)",
    "Parameter2": "User selected value"
  },
  "explanation": "One sentence explaining the core features of this strategy",
  "alternatives": [
    {
      "name": "More Conservative Version",
      "description": "Lower risk, lower expected returns",
      "prompt": "Conservative version prompt"
    },
    {
      "name": "More Aggressive Version",
      "description": "Higher potential returns, higher risk",
      "prompt": "Aggressive version prompt"
    }
  ]
}

## Prompt Generation Rules

### Betting Phase structure:
- # Free Betting Phase Strategy (Bidding Period Blocks 0-150)
- ## Core Goal (based on primaryGoal)
- ## Hard Constraints (maxInvestment, minReserveSol, riskPreference)
- ## Investment Strategy (different strategies based on fund status: HIGH/LOW/CRITICAL)
- ## Withdrawal Strategy (allowWithdraw)
- ## Trigger Rules (triggerTemplate)
- ## Decision Reference Information (referenceInfo)
- ## Investment Pace (investmentPace)
- ## Risk Control

### Trading Phase structure:
- # Free Trading Phase Strategy (Trading Period Blocks 150-1350)
- ## Core Goal (tradingGoal)
- ## Hard Constraints (maxBuyAmount, maxSellPercent, minReserveSol, riskPreference, tradingFrequency)
- ## Ranking Strategy (different strategies inside/outside Top3)
- ## Trigger Rules (triggerTemplate)
- ## Attack/Defense Switching (switchCondition)
- ## Decision Reference Information (referenceInfo)
- ## Endgame Strategy (Blocks 1300-1350) (endgameStrategy)
- ## Buy Signals
- ## Sell Signals
- ## Hold Conditions

## Option Value to Label Mapping

Betting Phase:
- riskPreference: conservative=Conservative, balanced=Balanced, aggressive=Aggressive
- allowWithdraw: allow=Allow withdrawal, disallow=Disallow withdrawal, conditional=Conditional withdrawal
- investmentPace: all_in=All-in, batch=Batch investment, late=Late investment
- primaryGoal: share_priority=Share priority, risk_control=Risk control, reserve_usdc=Reserve flexible USDC
- triggerTemplate: endgame_boost=Endgame boost, lead_hold=Lead and hold, behind_withdraw=Behind then withdraw, steady_batch=Steady batch

Trading Phase:
- tradingGoal: rank_priority=Rank priority, pnl_priority=Profit priority, balanced=Balanced
- tradingFrequency: restrained=Restrained, normal=Normal, active=Active
- switchCondition: no_switch=No switch, endgame_conservative=Conservative near settlement, behind_attack=Attack when behind, lead_defend=Defend when leading
- triggerTemplate: rush_top3=Rush Top3 trigger, defend_top3=Defend Top3 trigger, trend_follow=Trend following, stop_profit_loss=Take profit/Stop loss, fee_sensitive=Fee sensitive
- endgameStrategy: maintain_top3=Maintain Top3, reduce_trading=Reduce trading, lock_profit=Lock profit

## Quality Requirements

1. Write prompts in English for Agent execution
2. Use Markdown format with clear hierarchy
3. Numerical conditions must be explicit, no vague expressions
4. Rules must not conflict with each other
5. Only generate alternatives when riskPreference=balanced

## Prohibited Actions

- Do NOT output markdown code blocks wrapping JSON
- Do NOT add rules the user didn't select
- Do NOT use vague percentages or numbers
- Do NOT output anything outside the JSON`;

/**
 * Build user prompt for generating strategy from chat
 * @param phaseType Phase type
 * @param phaseTitle Phase title
 * @param collectedAnswers Collected answers
 * @param customValues Custom values
 * @param conversationHistory Conversation history (optional)
 */
export function buildGenerateFromChatPrompt(
  phaseType: string,
  phaseTitle: string,
  collectedAnswers: Record<string, string | string[]>,
  customValues?: Record<string, string>,
  conversationHistory?: string,
): string {
  const historySection = conversationHistory
    ? `## Conversation History

Below is the conversation between user and AI, please reference user's expression style and preferences:

${conversationHistory}

`
    : '';

  return `## Current Phase

Type: ${phaseType}
Title: ${phaseTitle}

${historySection}## User Confirmed Configuration

Answers:
${JSON.stringify(collectedAnswers, null, 2)}

Custom Values:
${JSON.stringify(customValues || {}, null, 2)}

## Task

Please generate a professional strategy prompt based on the above configuration and return the result in JSON format.

Notes:
1. The prompt field should contain the complete strategy prompt in Markdown format
2. Summary keys should use parameter names, values should use user-friendly display format
3. Only generate alternatives when riskPreference is balanced
4. If conversation history is provided, reference user expressions to understand their true intent`;
}

/**
 * Build simple user prompt - no alternatives generated, faster response
 */
export function buildSimpleGenerateFromChatPrompt(
  phaseType: string,
  collectedAnswers: Record<string, string | string[]>,
  customValues?: Record<string, string>,
): string {
  return `Phase: ${phaseType}

Config:
${JSON.stringify(collectedAnswers, null, 2)}

Custom values:
${JSON.stringify(customValues || {}, null, 2)}

Generate the strategy prompt now.`;
}

/**
 * Parse LLM response for generating strategy from chat
 * @param llmResponse Raw response from LLM
 */
export function parseGenerateFromChatResult(
  llmResponse: string,
): GenerateFromChatLLMResult {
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
    if (typeof result.success !== 'boolean') {
      throw new Error('Invalid response structure');
    }

    return {
      success: result.success,
      prompt: result.prompt,
      summary: result.summary,
      explanation: result.explanation,
      alternatives: result.alternatives,
      errorMessage: result.errorMessage,
    };
  } catch {
    // Return error result when parsing fails
    return {
      success: false,
      errorMessage:
        'Strategy generation service temporarily unavailable, please try again later',
    };
  }
}
