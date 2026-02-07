import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * 决策 Action 枚举
 */
export enum DecisionAction {
  BUY = 'BUY',
  SELL = 'SELL',
  HOLD = 'HOLD',
}

/**
 * OpenClaw 提交决策 DTO
 */
export class OpenClawDecisionDto {
  @ApiProperty({
    description: '决策动作',
    enum: DecisionAction,
    example: DecisionAction.BUY,
  })
  @IsNotEmpty()
  @IsEnum(DecisionAction)
  action: DecisionAction;

  @ApiProperty({
    description: '数量 (数字、MAX 或百分比如 50%)',
    example: '0.5',
  })
  @IsNotEmpty()
  @IsString()
  amount: string;

  @ApiProperty({
    description: '决策理由 (可选，用于记录思考过程)',
    example: '根据当前价格和排名决定买入...',
    required: false,
  })
  @IsOptional()
  @IsString()
  reason?: string;
}

/**
 * 决策执行结果 DTO
 */
export class OpenClawDecisionResultDto {
  @ApiProperty({
    description: '是否执行成功',
    example: true,
  })
  success: boolean;

  @ApiProperty({
    description: '执行的动作',
    enum: DecisionAction,
    example: DecisionAction.BUY,
  })
  action: DecisionAction;

  @ApiProperty({
    description: '实际执行的数量 (lamports 或 token 数量)',
    example: '500000000',
    nullable: true,
  })
  executedAmount: string | null;

  @ApiProperty({
    description: '交易签名 (如果执行了链上交易)',
    example: '5Kq...',
    nullable: true,
  })
  txSignature: string | null;

  @ApiProperty({
    description: '错误信息 (如果执行失败)',
    example: 'Insufficient balance',
    nullable: true,
  })
  error: string | null;

  @ApiProperty({
    description: 'ThinkReason ID (如果记录了决策理由)',
    example: 123,
    nullable: true,
  })
  thinkReasonId: number | null;
}
