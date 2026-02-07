import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * 数据源配置
 */
export class DataSourceConfigDto {
  @ApiProperty({
    description: '是否使用官方数据源',
    example: true,
    default: true,
  })
  @IsBoolean()
  useOfficial: boolean;

  @ApiProperty({
    description: '是否启用K线数据',
    example: true,
    default: true,
  })
  @IsBoolean()
  kline: boolean;

  @ApiProperty({
    description: '启用的指标',
    example: ['EMA', 'MACD', 'KDJ'],
    isArray: true,
    enum: ['EMA', 'MACD', 'KDJ'],
  })
  @IsArray()
  @IsEnum(['EMA', 'MACD', 'KDJ'], { each: true })
  indicators: string[];

  @ApiProperty({
    description: '是否启用Holders数据',
    example: true,
    default: true,
  })
  @IsBoolean()
  holders: boolean;

  @ApiProperty({
    description: '是否启用Token元数据',
    example: true,
    default: true,
  })
  @IsBoolean()
  tokenMetadata: boolean;

  [key: string]: any;
}

/**
 * 数值范围
 */
export class RangeDto {
  @ApiProperty({
    description: '最小值',
    required: false,
    example: 0,
  })
  @IsOptional()
  @IsNumber()
  min?: number;

  @ApiProperty({
    description: '最大值',
    required: false,
    example: 100,
  })
  @IsOptional()
  @IsNumber()
  max?: number;

  [key: string]: any;
}

/**
 * 筛选器配置
 */
export class FilterConfigDto {
  @ApiProperty({
    description: '进度筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  progress?: RangeDto;

  @ApiProperty({
    description: '时间筛选(分钟)',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  time?: RangeDto;

  @ApiProperty({
    description: '池子筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  pool?: RangeDto;

  @ApiProperty({
    description: '市值筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  marketCap?: RangeDto;

  @ApiProperty({
    description: '成交额筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  volume?: RangeDto;

  @ApiProperty({
    description: '交易数筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  trades?: RangeDto;

  @ApiProperty({
    description: '净买入筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  netBuy?: RangeDto;

  @ApiProperty({
    description: '买笔数筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  buyCount?: RangeDto;

  @ApiProperty({
    description: '卖笔数筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  sellCount?: RangeDto;

  @ApiProperty({
    description: '前10持仓大户筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  top10Holders?: RangeDto;

  @ApiProperty({
    description: '持有人数筛选',
    type: RangeDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RangeDto)
  holderCount?: RangeDto;

  [key: string]: any;
}

/**
 * Telegram通知配置
 */
export class TelegramNotificationDto {
  @ApiProperty({
    description: 'Telegram Chat ID',
    example: '123456789',
  })
  @IsString()
  @IsNotEmpty()
  chatId: string;

  @ApiProperty({
    description: 'Telegram Bot Token',
    example: '1234567890:ABCdefGHIjklMNOpqrsTUVwxyz',
  })
  @IsString()
  @IsNotEmpty()
  token: string;

  [key: string]: any;
}

/**
 * 通知配置
 */
export class NotificationConfigDto {
  @ApiProperty({
    description: 'Telegram通知配置',
    type: TelegramNotificationDto,
    required: false,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => TelegramNotificationDto)
  telegram?: TelegramNotificationDto;

  @ApiProperty({
    description: '邮箱地址',
    example: 'user@example.com',
    required: false,
  })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({
    description: '是否启用出外盘提醒',
    example: true,
    default: false,
  })
  @IsBoolean()
  notifyOnExternalSale: boolean;

  @ApiProperty({
    description: '是否启用暂停交易提醒',
    example: true,
    default: true,
  })
  @IsBoolean()
  notifyOnPause: boolean;

  [key: string]: any;
}

/**
 * Agent频率枚举
 */
export enum AgentFrequency {
  TEN_SECOND = '10s',
  ONE_MINUTE = '1m',
  THREE_MINUTE = '3m',
  FIVE_MINUTE = '5m',
  TEN_MINUTE = '10m',
}

