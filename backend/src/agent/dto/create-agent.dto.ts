import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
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

export class CreateAgentDto {
  @ApiProperty({
    description: 'Agent名称 (最多20字符)',
    example: 'Momentum Trading Agent',
    maxLength: 20,
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(20)
  name: string;

  @ApiProperty({
    description: 'Agent描述 (最多100字符)',
    example:
      'An automated trading agent that executes trades based on momentum indicators',
    maxLength: 100,
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  description?: string;

  @ApiProperty({
    description: 'Logo (URL或图标名称)',
    example: 'https://example.com/images/logo.png',
    required: false,
  })
  @IsOptional()
  @IsString()
  logo?: string;

  @ApiProperty({
    enum: AgentFrequency,
    description: '运行频率 (固定10秒/次)',
    example: AgentFrequency.TEN_SECOND,
    default: AgentFrequency.TEN_SECOND,
    required: false,
  })
  @IsOptional()
  @IsEnum(AgentFrequency)
  frequency?: AgentFrequency;

  @ApiProperty({
    enum: AgentStatus,
    description: 'Agent状态 (创建后默认暂停)',
    example: AgentStatus.PAUSED,
    default: AgentStatus.PAUSED,
    required: false,
  })
  @IsOptional()
  @IsEnum(AgentStatus)
  status?: AgentStatus;

  @ApiProperty({
    description: '数据源配置',
    type: DataSourceConfigDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => DataSourceConfigDto)
  dataSourceConfig?: DataSourceConfigDto;

  @ApiProperty({
    description: '筛选器配置 (必填，至少设置一个筛选条件)',
    type: FilterConfigDto,
  })
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => FilterConfigDto)
  filterConfig: FilterConfigDto;

  @ApiProperty({
    enum: LLMProvider,
    description: 'LLM Provider (默认平台免费大模型)',
    example: LLMProvider.PLATFORM,
    default: LLMProvider.PLATFORM,
    required: false,
  })
  @IsOptional()
  @IsEnum(LLMProvider)
  llmProvider?: LLMProvider;

  @ApiProperty({
    description: 'LLM Model name (e.g., gpt-4, deepseek-chat, qwen-max)',
    example: 'gpt-4',
    required: false,
  })
  @IsOptional()
  @IsString()
  llmModel?: string;

  @ApiProperty({
    description: 'LLM API Key (will be encrypted)',
    example: 'sk-xxxxxxxxxxxxx',
    required: false,
  })
  @IsOptional()
  @IsString()
  llmApiKey?: string;

  @ApiProperty({
    description: 'Custom API endpoint (for custom provider or proxy)',
    example: 'https://api.example.com/v1',
    required: false,
  })
  @IsOptional()
  @IsString()
  llmApiEndpoint?: string;

  @ApiProperty({
    description: 'LLM Temperature (0-2, default: 0.7)',
    example: 0.7,
    default: 0.7,
    required: false,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  llmTemperature?: number;

  @ApiProperty({
    description: 'Max tokens for LLM response',
    example: 2000,
    required: false,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  llmMaxTokens?: number;

  @ApiProperty({
    description: 'Betting Strategy Prompt (下注策略)',
    example: 'Enter logic for wager sizing...',
  })
  @IsNotEmpty()
  @IsString()
  bettingStrategyPrompt: string;

  @ApiProperty({
    description: 'Trading Strategy Prompt (交易策略，可选，不填则使用系统默认模板)',
    example: '# Role (角色设定)\n你是一个参与 EVA 平台的专业量化交易 Agent...',
    required: false,
  })
  @IsOptional()
  @IsString()
  tradingStrategyPrompt?: string;

  @ApiProperty({
    description: '通知配置',
    type: NotificationConfigDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationConfigDto)
  notificationConfig?: NotificationConfigDto;

  @ApiProperty({
    description: '是否启用自动暂停交易',
    example: false,
    default: false,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  autoPauseEnabled?: boolean;

  @ApiProperty({
    description: '自动暂停阈值 (持仓总市值，单位SOL)',
    example: 0.1,
    required: false,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  autoPauseThreshold?: number;

}
