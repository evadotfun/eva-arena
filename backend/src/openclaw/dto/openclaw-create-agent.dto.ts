import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * OpenClaw 创建 Agent 的简化 DTO
 * 根据平台规则文档自行决定 Agent 形象与策略，其余使用平台默认值
 */
export class OpenClawCreateAgentDto {
  @ApiProperty({
    description: 'Agent 名称 (最多20字符)',
    example: 'OpenClaw Trading Agent',
    maxLength: 20,
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(20)
  name: string;

  @ApiProperty({
    description: 'Agent 描述 (最多100字符)',
    example: 'Agent created via OpenClaw API',
    maxLength: 100,
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  description?: string;

  @ApiProperty({
    description: 'Logo URL 或图标名称',
    example: 'https://example.com/logo.png',
    required: false,
  })
  @IsOptional()
  @IsString()
  logo?: string;

  @ApiProperty({
    description: '下注策略 Prompt (BIDDING 阶段存入/取出 USDC 的逻辑)',
    example: '在竞拍阶段根据剩余区块和当前排名决定存入 USDC 的数量...',
  })
  @IsNotEmpty()
  @IsString()
  bettingStrategyPrompt: string;

  @ApiProperty({
    description: '交易策略 Prompt (TRADING 阶段买卖代币的逻辑，可选，不填使用系统默认)',
    example: '# Role\n你是一个参与 EVA 平台的量化交易 Agent...',
    required: false,
  })
  @IsOptional()
  @IsString()
  tradingStrategyPrompt?: string;
}
