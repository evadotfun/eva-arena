import { ApiProperty } from '@nestjs/swagger';

import { AgentStatus, LLMProvider } from './agent-list.dto';

export class AgentDetailDto {
  @ApiProperty({
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  id: string;

  @ApiProperty({
    description: 'User ID',
    example: '123e4567-e89b-12d3-a456-426614174001',
  })
  userId: string;

  @ApiProperty({
    description: 'Agent name',
    example: 'Momentum Trading Agent',
  })
  name: string;

  @ApiProperty({
    description: 'Agent description',
    example:
      'An automated trading agent that executes trades based on momentum indicators and technical analysis',
    required: false,
  })
  description?: string;

  @ApiProperty({
    description: 'Agent logo (URL或图标名称)',
    example: 'https://example.com/images/agent-logo.png',
    required: false,
  })
  logo?: string;

  @ApiProperty({
    description: 'Turnkey address (Solana 钱包地址)',
    example: '5abc...xyz',
  })
  turnkeyAddress: string;

  @ApiProperty({
    description: '运行频率',
    example: '3m',
  })
  frequency: string;

  @ApiProperty({
    enum: AgentStatus,
    description: 'Agent status',
    example: AgentStatus.ACTIVE,
  })
  status: AgentStatus;

  @ApiProperty({
    description: '数据源配置',
    example: {
      useOfficial: true,
      kline: true,
      indicators: ['EMA', 'MACD'],
      holders: true,
      tokenMetadata: true,
    },
  })
  dataSourceConfig: any;

  @ApiProperty({
    description: '筛选器配置',
    example: { marketCap: { min: 1000, max: 100000 } },
  })
  filterConfig: any;

  @ApiProperty({
    enum: LLMProvider,
    description: 'LLM Provider',
    example: LLMProvider.PLATFORM,
  })
  llmProvider: LLMProvider;

  @ApiProperty({
    description: 'LLM Model name',
    example: 'gpt-4',
    required: false,
  })
  llmModel?: string;

  @ApiProperty({
    description: 'LLM API Key (masked for security)',
    example: '***...***',
    required: false,
  })
  llmApiKey?: string;

  @ApiProperty({
    description: 'Custom API endpoint',
    example: 'https://api.example.com/v1',
    required: false,
  })
  llmApiEndpoint?: string;

  @ApiProperty({
    description: 'LLM Temperature (0-2)',
    example: 0.7,
    required: false,
  })
  llmTemperature?: number;

  @ApiProperty({
    description: 'Max tokens for LLM response',
    example: 2000,
    required: false,
  })
  llmMaxTokens?: number;

  @ApiProperty({
    description: 'Betting Strategy Prompt (下注策略，立即生效)',
    example: 'Enter logic for wager sizing...',
  })
  bettingStrategyPrompt: string;

  @ApiProperty({
    description: 'Trading Strategy Prompt (交易策略，立即生效)',
    example: 'Enter logic for entry/exit execution...',
  })
  tradingStrategyPrompt: string;

  @ApiProperty({
    description: '通知配置',
    example: {
      telegram: { chatId: '123456', token: 'xxx' },
      email: 'user@example.com',
      notifyOnExternalSale: true,
      notifyOnPause: true,
    },
    required: false,
  })
  notificationConfig?: any;

  @ApiProperty({
    description: '是否启用自动暂停',
    example: false,
  })
  autoPauseEnabled: boolean;

  @ApiProperty({
    description: '自动暂停阈值',
    example: 0.1,
    required: false,
  })
  autoPauseThreshold?: number;

  // Balance tracking fields
  @ApiProperty({
    description: '总充值 SOL',
    example: 10.0,
  })
  totalDeposited: number;

  @ApiProperty({
    description: '已提现 SOL',
    example: 5.0,
  })
  totalWithdrawn: number;

  @ApiProperty({
    description: '总 PnL (SOL)',
    example: 0.5,
  })
  totalPnl: number;

  @ApiProperty({
    description: '创建费用',
    example: 0.1,
  })
  creationFee: number;

  @ApiProperty({
    description: 'Creation timestamp',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;

  @ApiProperty({
    description: 'Last update timestamp',
    example: '2025-01-01T00:00:00.000Z',
  })
  updatedAt: Date;
}
