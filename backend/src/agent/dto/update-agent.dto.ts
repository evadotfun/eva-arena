import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import {
  AgentFrequency,
  DataSourceConfigDto,
  FilterConfigDto,
  NotificationConfigDto,
} from './agent-config.dto';
import { AgentStatus, LLMProvider } from './agent-list.dto';

export class UpdateAgentDto {
  @ApiProperty({
    required: false,
    description: 'Agent名称 (最多20字符)',
    example: 'Updated Agent Name',
    maxLength: 20,
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  name?: string;

  @ApiProperty({
    required: false,
    description: 'Agent描述 (最多100字符)',
    example: 'Updated agent description',
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  description?: string;

  @ApiProperty({
    required: false,
    description: 'Logo (URL或图标名称)',
    example: 'https://example.com/images/new-logo.png',
  })
  @IsOptional()
  @IsString()
  logo?: string;

  @ApiProperty({
    required: false,
    enum: AgentFrequency,
    description: '运行频率 (1m/3m/5m)',
    example: AgentFrequency.FIVE_MINUTE,
  })
  @IsOptional()
  @IsEnum(AgentFrequency)
  frequency?: AgentFrequency;

  @ApiProperty({
    required: false,
    enum: AgentStatus,
    description: 'Agent状态',
    example: AgentStatus.PAUSED,
  })
  @IsOptional()
  @IsEnum(AgentStatus)
  status?: AgentStatus;

  @ApiProperty({
    required: false,
    description: '数据源配置',
    type: DataSourceConfigDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => DataSourceConfigDto)
  dataSourceConfig?: DataSourceConfigDto;

  @ApiProperty({
    required: false,
    description: '筛选器配置',
    type: FilterConfigDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => FilterConfigDto)
  filterConfig?: FilterConfigDto;

  @ApiProperty({
    required: false,
    enum: LLMProvider,
    description: 'LLM Provider',
    example: LLMProvider.DEEPSEEK,
  })
  @IsOptional()
  @IsEnum(LLMProvider)
  llmProvider?: LLMProvider;

  @ApiProperty({
    required: false,
    description: 'LLM Model name',
    example: 'gpt-4-turbo',
  })
  @IsOptional()
  @IsString()
  llmModel?: string;

  @ApiProperty({
    required: false,
    description: 'LLM API Key (will be encrypted)',
    example: 'sk-xxxxxxxxxxxxx',
  })
  @IsOptional()
  @IsString()
  llmApiKey?: string;

  @ApiProperty({
    required: false,
    description: 'Custom API endpoint',
    example: 'https://api.example.com/v1',
  })
  @IsOptional()
  @IsString()
  llmApiEndpoint?: string;

  @ApiProperty({
    required: false,
    description: 'LLM Temperature (0-2)',
    example: 0.8,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  llmTemperature?: number;

  @ApiProperty({
    required: false,
    description: 'Max tokens for LLM response',
    example: 4000,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  llmMaxTokens?: number;

  @ApiProperty({
    required: false,
    description: 'Betting Strategy Prompt (下注策略)',
    example: 'Enter logic for wager sizing...',
  })
  @IsOptional()
  @IsString()
  bettingStrategyPrompt?: string;

  @ApiProperty({
    required: false,
    description: 'Trading Strategy Prompt (交易策略)',
    example: 'Enter logic for trading...',
  })
  @IsOptional()
  @IsString()
  tradingStrategyPrompt?: string;

  @ApiProperty({
    required: false,
    description: '通知配置',
    type: NotificationConfigDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationConfigDto)
  notificationConfig?: NotificationConfigDto;

  @ApiProperty({
    required: false,
    description: '是否启用自动暂停交易',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  autoPauseEnabled?: boolean;

  @ApiProperty({
    required: false,
    description: '自动暂停阈值 (持仓总市值，单位SOL)',
    example: 0.5,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  autoPauseThreshold?: number;
}
