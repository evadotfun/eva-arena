import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';

// ======== Enums ========

export enum WalletTransactionType {
  DEPOSIT = 'DEPOSIT',
  WITHDRAW = 'WITHDRAW',
}

export enum WalletTransactionStatus {
  SUCCESS = 'SUCCESS',
  PENDING = 'PENDING',
  FAILED = 'FAILED',
}

// ======== Query DTOs ========

export class GetTransactionsQueryDto {
  @ApiPropertyOptional({
    description: '交易类型过滤',
    enum: WalletTransactionType,
  })
  @IsOptional()
  @IsEnum(WalletTransactionType)
  type?: WalletTransactionType;

  @ApiPropertyOptional({
    description: '页码 (从1开始)',
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({
    description: '每页记录数',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

// ======== Response DTOs ========

export class WalletTransactionDto {
  @ApiProperty({ description: '交易类型', enum: WalletTransactionType })
  type: WalletTransactionType;

  @ApiProperty({ description: '交易哈希' })
  signature: string;

  @ApiProperty({ description: '交易时间 (相对时间, 如 "10m ago")' })
  timeAgo: string;

  @ApiProperty({ description: '交易时间戳 (Unix秒)' })
  timestamp: number;

  @ApiProperty({ description: 'SOL金额' })
  amount: string;

  @ApiProperty({ description: '交易状态', enum: WalletTransactionStatus })
  status: WalletTransactionStatus;
}

export class WalletTransactionListResponseDto {
  @ApiProperty({ type: [WalletTransactionDto] })
  transactions: WalletTransactionDto[];

  @ApiProperty({ description: '总记录数' })
  totalRecords: number;

  @ApiProperty({ description: '当前页码' })
  page: number;

  @ApiProperty({ description: '每页记录数' })
  limit: number;

  @ApiProperty({ description: '总页数' })
  totalPages: number;
}
