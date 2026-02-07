import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';

export enum AgentStatus {
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  WAITING = 'WAITING', // Agent 已激活，但等待下一轮开始（skipTrenchId = 当前 trench）
}

export enum LLMProvider {
  OPENAI = 'OPENAI',
  DEEPSEEK = 'DEEPSEEK',
  QWEN = 'QWEN',
  CLAUDE = 'CLAUDE',
  GEMINI = 'GEMINI',
  MOONSHOT = 'MOONSHOT',
  ZHIPU = 'ZHIPU',
  MINIMAX = 'MINIMAX',
  BAICHUAN = 'BAICHUAN',
  PLATFORM = 'PLATFORM',
  CUSTOM = 'CUSTOM',
}

export class AgentListQueryDto {
  @ApiProperty({
    required: false,
    enum: AgentStatus,
    description: 'Filter by agent status',
    example: AgentStatus.ACTIVE,
  })
  @IsOptional()
  @IsEnum(AgentStatus)
  status?: AgentStatus;
}

export class AgentItemDto {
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
      'An automated trading agent that executes trades based on momentum indicators',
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
    description: 'Turnkey address',
    example: '0x9876543210fedcba9876543210fedcba98765432',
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
    description: '总 PnL (SOL)',
    example: 0.5,
  })
  totalPnl: number;

  @ApiProperty({
    description: 'Betting strategy prompt (includes pending if available)',
    example: 'You are a conservative agent...',
    required: false,
  })
  bettingStrategyPrompt?: string;

  @ApiProperty({
    description: 'Trading strategy prompt (includes pending if available)',
    example: 'You are a surfer agent...',
    required: false,
  })
  tradingStrategyPrompt?: string;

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

export class AgentListResponseDto {
  @ApiProperty({
    type: [AgentItemDto],
    description: 'List of agents (no pagination)',
  })
  agents: AgentItemDto[];
}
