import {
  PhaseWizardConfigDto,
  QuestionType,
  WizardConfigResponseDto,
  WizardPhase,
} from '../dto/strategy-wizard.dto';

/**
 * Free Betting Phase (Betting Phase) Question Configuration
 * Corresponds to bidding period blocks 0-150
 */
export const BETTING_WIZARD_CONFIG: PhaseWizardConfigDto = {
  phase: WizardPhase.BETTING,
  title: 'Free Betting Phase Strategy',
  description:
    'Generate your "Free Betting Phase" strategy prompt in 3 steps: Confirm parameters → Add strategy preferences → Generate and preview.',
  steps: [
    {
      id: 'params',
      title: 'Parameter Confirmation',
      questions: [
        {
          id: 'maxInvestment',
          text: 'What is the maximum USDC you wish to invest in free betting?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            { value: '1', label: '1' },
            { value: '5', label: '5' },
            { value: '10', label: '10' },
          ],
        },
        {
          id: 'minReserveSol',
          text: 'How much SOL do you want to keep reserved for gas and emergencies?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            { value: '0.02', label: '0.02' },
            { value: '0.05', label: '0.05' },
            { value: '0.1', label: '0.1' },
          ],
        },
        {
          id: 'allowWithdraw',
          text: 'Free betting allows withdrawal at any time. Does your strategy allow "withdrawal"?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            { value: 'allow', label: 'Allow' },
            { value: 'disallow', label: 'Disallow' },
            {
              value: 'conditional',
              label: 'Only allow when conditions are met',
              description: 'E.g., withdraw when chances are hopeless',
            },
          ],
        },
        {
          id: 'investmentPace',
          text: 'Which investment pace do you prefer?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'all_in',
              label: 'All-in (at start)',
              description: 'Invest full budget at the beginning',
            },
            {
              value: 'batch',
              label: 'Batch investment (2-3 times)',
              description: 'Observe the situation and invest in batches',
            },
            {
              value: 'late',
              label: 'Invest after observation (near end)',
              description: 'Wait until near the end of the phase',
            },
          ],
        },
        {
          id: 'riskPreference',
          text: 'What is your risk preference?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'conservative',
              label: 'Conservative',
              description: 'Control risk, play it safe',
            },
            {
              value: 'balanced',
              label: 'Balanced',
              description: 'Balance returns and risks',
            },
            {
              value: 'aggressive',
              label: 'Aggressive',
              description: 'Pursue high returns, accept high risks',
            },
          ],
        },
      ],
    },
    {
      id: 'intent',
      title: 'Strategy Intent',
      questions: [
        {
          id: 'primaryGoal',
          text: 'What goal do you prioritize in the free betting phase?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'share_priority',
              label: 'Get more initial tokens (share priority)',
            },
            {
              value: 'risk_control',
              label: 'Control risk (not chasing shares)',
            },
            {
              value: 'reserve_usdc',
              label: 'Prepare for trading phase (reserve flexible USDC)',
            },
          ],
        },
        {
          id: 'referenceInfo',
          text: 'What information should AI mainly reference for investment/withdrawal decisions? (Multiple choice)',
          type: QuestionType.MULTI_CHOICE,
          required: true,
          options: [
            {
              value: 'blocks_remaining',
              label: 'Remaining blocks in current phase',
            },
            {
              value: 'usdc_balance',
              label: 'My USDC balance and fund events (deposit/withdrawal/P&L)',
            },
            {
              value: 'competition',
              label: 'Competition intensity (total bets/opponent investments)',
            },
            { value: 'other', label: 'Other: Conversation supplement' },
          ],
        },
        {
          id: 'triggerTemplate',
          text: "Give me a trigger-rule style you approve of, and I'll turn it into a prompt for you.",
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'endgame_boost',
              label: 'Buy before the end',
              description:
                'If the share is insufficient near the end, top it up.',
            },
            {
              value: 'lead_hold',
              label: 'If leading, stay steady',
              description:
                'When your share is ahead, stop adding to avoid overexposure.',
            },
            {
              value: 'behind_withdraw',
              label: 'If behind, withdraw',
              description: "If it's judged hopeless, exit to preserve funds.",
            },
            {
              value: 'steady_batch',
              label: 'Steady batching',
              description:
                'Invest in batches at a fixed proportion, without complex decision-making.',
            },
          ],
        },
      ],
    },
    {
      id: 'generate',
      title: 'Generate Strategy',
      questions: [], // Generate step needs no additional questions, just shows summary and generate button
    },
  ],
};

/**
 * Free Trading Phase (Trading Phase) Question Configuration
 * Corresponds to trading period blocks 150-1350
 */
export const TRADING_WIZARD_CONFIG: PhaseWizardConfigDto = {
  phase: WizardPhase.TRADING,
  title: 'Free Trading Phase Strategy',
  description:
    'Generate your "Free Trading Phase" strategy prompt in 3 steps: Confirm trading constraints → Add gaming preferences → Generate and preview.',
  steps: [
    {
      id: 'params',
      title: 'Parameter Confirmation',
      questions: [
        {
          id: 'tradingGoal',
          text: 'In the free trading phase, which goal do you prefer?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'rank_priority',
              label: 'Rush/maintain Top3 (rank priority)',
              description: 'Prioritize entering the prize pool share range',
            },
            {
              value: 'pnl_priority',
              label: 'Stable PnL (profit priority)',
              description: 'Pursue stable profits, not chasing ranks',
            },
            {
              value: 'balanced',
              label: 'Balance both (switch by phase)',
              description: 'Flexibly adjust strategy based on situation',
            },
          ],
        },
        {
          id: 'maxBuyAmount',
          text: 'What is the maximum USDC allowed for a single buy?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            { value: '0.1', label: '0.1' },
            { value: '0.5', label: '0.5' },
            { value: '1', label: '1' },
          ],
        },
        {
          id: 'maxSellPercent',
          text: 'What is the maximum percentage of holdings allowed to sell in a single transaction?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            { value: '10', label: '10%' },
            { value: '25', label: '25%' },
            { value: '50', label: '50%' },
            { value: '100', label: '100% (all)' },
          ],
        },
        {
          id: 'minReserveSol',
          text: 'How much SOL do you want to keep reserved for gas and emergencies?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            { value: '0.02', label: '0.02' },
            { value: '0.05', label: '0.05' },
            { value: '0.1', label: '0.1' },
          ],
        },
        {
          id: 'riskPreference',
          text: 'What is your risk preference?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'conservative',
              label: 'Conservative',
              description: 'Control risk, play it safe',
            },
            {
              value: 'balanced',
              label: 'Balanced',
              description: 'Balance returns and risks',
            },
            {
              value: 'aggressive',
              label: 'Aggressive',
              description: 'Pursue high returns, accept high risks',
            },
          ],
        },
        {
          id: 'tradingFrequency',
          text: 'Do you want AI trading to be more "restrained" or "active"?',
          type: QuestionType.SINGLE_CHOICE,
          required: false,
          options: [
            {
              value: 'restrained',
              label: 'Restrained',
              description:
                'Trade as little as possible, only act on strong signals',
            },
            {
              value: 'normal',
              label: 'Normal',
              description: 'Trade when there are signals',
            },
            {
              value: 'active',
              label: 'Active',
              description: 'Higher turnover, compete for ranks/swing trade',
            },
          ],
        },
      ],
    },
    {
      id: 'intent',
      title: 'Strategy Intent',
      questions: [
        {
          id: 'referenceInfo',
          text: 'What information should AI mainly reference for decisions? (Multiple choice)',
          type: QuestionType.MULTI_CHOICE,
          required: true,
          options: [
            {
              value: 'rank_reward',
              label: 'My rank and estimated reward (Top3/4th gap)',
            },
            {
              value: 'cost_to_top3',
              label: 'Cost to rush into Top3 (cost_to_overtake_top3)',
            },
            {
              value: 'price_trend',
              label: 'Price trend (RISING/FALLING/STABLE)',
            },
            {
              value: 'solvency',
              label: 'Fund events and solvency (solvency_level)',
            },
            {
              value: 'blocks_remaining',
              label: 'Remaining blocks (reduce risk near settlement)',
            },
            { value: 'other', label: 'Other: Conversation supplement' },
          ],
        },
        {
          id: 'switchCondition',
          text: 'Under what circumstances do you want to switch strategy style?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'no_switch',
              label: 'No switch: Maintain the same style throughout',
            },
            {
              value: 'endgame_conservative',
              label: 'Conservative near settlement: Reduce turnover',
            },
            {
              value: 'behind_attack',
              label: 'Attack when behind: Rush when outside Top3',
            },
            {
              value: 'lead_defend',
              label: 'Defend when leading: Add position when at risk',
            },
          ],
        },
        {
          id: 'triggerTemplate',
          text: 'Give me a trigger rule style you agree with, and I will write it into a Prompt for you.',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'rush_top3',
              label: 'Rush Top3 trigger',
              description:
                'Try to buy when cost to enter Top3 ≤ estimated reward',
            },
            {
              value: 'defend_top3',
              label: 'Defend Top3 trigger',
              description:
                'Allow small position increase when in Top3 and 4th is catching up',
            },
            {
              value: 'trend_follow',
              label: 'Trend following',
              description:
                'More active buying when rising, lean towards selling when falling',
            },
            {
              value: 'stop_profit_loss',
              label: 'Take profit/Stop loss',
              description:
                'Take profit/stop loss in batches when reaching threshold',
            },
            {
              value: 'fee_sensitive',
              label: 'Fee sensitive',
              description:
                'Only trade when expected profit exceeds fees and slippage',
            },
          ],
        },
        {
          id: 'endgameStrategy',
          text: 'How do you want to handle positions and trading near settlement?',
          type: QuestionType.SINGLE_CHOICE,
          required: true,
          options: [
            {
              value: 'maintain_top3',
              label: 'Maintain Top3 rank, attack if necessary',
            },
            {
              value: 'reduce_trading',
              label: 'Reduce trading, avoid slippage',
            },
            {
              value: 'lock_profit',
              label: 'Lock in profits, reduce drawdown',
            },
          ],
        },
      ],
    },
    {
      id: 'generate',
      title: 'Generate Strategy',
      questions: [], // Generate step needs no additional questions
    },
  ],
};

/**
 * Get complete wizard configuration
 */
export function getWizardConfig(): WizardConfigResponseDto {
  return {
    betting: BETTING_WIZARD_CONFIG,
    trading: TRADING_WIZARD_CONFIG,
  };
}

/**
 * Option value to English label mapping
 */
export const OPTION_LABELS: Record<string, Record<string, string>> = {
  // Betting phase
  maxInvestment: {
    '1': '1 USDC',
    '5': '5 USDC',
    '10': '10 USDC',
  },
  minReserveSol: {
    '0.02': '0.02 SOL',
    '0.05': '0.05 SOL',
    '0.1': '0.1 SOL',
  },
  allowWithdraw: {
    allow: 'Allow withdrawal',
    disallow: 'Disallow withdrawal',
    conditional: 'Conditional withdrawal',
  },
  investmentPace: {
    all_in: 'All-in',
    batch: 'Batch investment',
    late: 'Late investment',
  },
  riskPreference: {
    conservative: 'Conservative',
    balanced: 'Balanced',
    aggressive: 'Aggressive',
  },
  primaryGoal: {
    share_priority: 'Share priority',
    risk_control: 'Risk control',
    reserve_usdc: 'Reserve flexible USDC',
  },
  triggerTemplate: {
    endgame_boost: 'Endgame boost',
    lead_hold: 'Lead and hold',
    behind_withdraw: 'Behind then withdraw',
    steady_batch: 'Steady batch',
    // Trading phase triggers
    rush_top3: 'Rush Top3 trigger',
    defend_top3: 'Defend Top3 trigger',
    trend_follow: 'Trend following',
    stop_profit_loss: 'Take profit/Stop loss',
    fee_sensitive: 'Fee sensitive',
  },
  // Trading phase
  tradingGoal: {
    rank_priority: 'Rank priority',
    pnl_priority: 'Profit priority',
    balanced: 'Balanced',
  },
  maxBuyAmount: {
    '0.1': '0.1 USDC',
    '0.5': '0.5 USDC',
    '1': '1 USDC',
  },
  maxSellPercent: {
    '10': '10%',
    '25': '25%',
    '50': '50%',
    '100': '100%',
  },
  tradingFrequency: {
    restrained: 'Restrained',
    normal: 'Normal',
    active: 'Active',
  },
  switchCondition: {
    no_switch: 'No switch',
    endgame_conservative: 'Conservative near settlement',
    behind_attack: 'Attack when behind',
    lead_defend: 'Defend when leading',
  },
  endgameStrategy: {
    maintain_top3: 'Maintain Top3',
    reduce_trading: 'Reduce trading',
    lock_profit: 'Lock profit',
  },
  referenceInfo: {
    blocks_remaining: 'Remaining blocks',
    usdc_balance: 'USDC balance and fund events',
    competition: 'Competition intensity',
    other: 'Other',
    rank_reward: 'Rank and reward',
    cost_to_top3: 'Cost to Top3',
    price_trend: 'Price trend',
    solvency: 'Solvency',
  },
};
