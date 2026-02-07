import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

/**
 * ThinkReason 查询 DTO
 */
export class ThinkReasonQueryDto {
  @ApiPropertyOptional({
    description: 'Filter by on-chain trench ID',
    example: '123',
  })
  @IsOptional()
  @IsString()
  trenchId?: string;

  @ApiPropertyOptional({
    description: 'Page number (1-indexed)',
    example: 1,
    default: 1,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number;

  @ApiPropertyOptional({
    description: 'Items per page',
    example: 20,
    default: 20,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  limit?: number;
}

/**
 * Token 使用统计
 */
export class TokenUsageDto {
  @ApiProperty({ description: 'Input tokens (prompt)', example: 1500 })
  promptTokens: number;

  @ApiProperty({ description: 'Output tokens (completion)', example: 200 })
  completionTokens: number;

  @ApiProperty({ description: 'Total tokens used', example: 1700 })
  totalTokens: number;
}

/**
 * ThinkReason 响应项
 */
export class ThinkReasonItemDto {
  @ApiProperty({ description: 'ThinkReason ID', example: 1 })
  id: number;

  @ApiPropertyOptional({
    description: 'User wallet address (turnkey address)',
    example: 'So11111111111111111111111111111111111111112',
  })
  userAddress?: string;

  @ApiPropertyOptional({
    description: 'On-chain trench ID',
    example: '123',
  })
  trenchId?: string;

  @ApiPropertyOptional({
    description: 'Trench phase (bidding, trading, settlement)',
    example: 'trading',
  })
  phase?: string;

  @ApiProperty({
    description: 'Status: ACTION (executed) or INACTION (hold/not executed)',
    example: 'ACTION',
    enum: ['ACTION', 'INACTION'],
  })
  status: string;

  @ApiPropertyOptional({
    description: 'Full prompt sent to LLM',
    example: 'You are a trading agent...',
  })
  prompt?: string;

  @ApiPropertyOptional({
    description: 'Raw LLM response JSON',
    example: '{"action": "BUY", "amount": "50%", ...}',
  })
  rawResponse?: string;

  @ApiProperty({
    description: 'Analysis + Reason combined content',
    example: 'Based on current market conditions...',
  })
  content: string;

  @ApiProperty({
    description: 'Action taken (BUY:0.5, SELL:MAX, HOLD)',
    example: 'BUY:50%',
  })
  action: string;

  @ApiProperty({ description: 'Token usage statistics', type: TokenUsageDto })
  tokenUsage: TokenUsageDto;

  @ApiPropertyOptional({
    description: 'Estimated LLM call cost in USD',
    example: 0.00042,
  })
  estimatedCost?: number;

  @ApiProperty({ description: 'Created timestamp' })
  createdAt: Date;
}

/**
 * ThinkReason 列表响应
 */
export class ThinkReasonListResponseDto {
  @ApiProperty({
    description: 'List of think reasons',
    type: [ThinkReasonItemDto],
  })
  thinkReasons: ThinkReasonItemDto[];

  @ApiProperty({ description: 'Total count', example: 100 })
  total: number;

  @ApiProperty({ description: 'Current page', example: 1 })
  page: number;

  @ApiProperty({ description: 'Items per page', example: 20 })
  limit: number;
}
