import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

// 导出 WebSocket 事件 DTO
export * from './ws-events.dto';

/**
 * 交易类型枚举
 */
export enum TransactionType {
  DEPOSIT = 'DEPOSIT', // 竞拍阶段存入 USDC
  WITHDRAW = 'WITHDRAW', // 竞拍阶段取出 USDC
  BUY = 'BUY', // 交易阶段买入
  SELL = 'SELL', // 交易阶段卖出
  CLAIM = 'CLAIM', // 结算后领取
  PRIZE = 'PRIZE', // 奖励分发
}

/**
 * 价格单位枚举
 */
export enum PriceUnit {
  USDC = 'USDC',
}

/**
 * Trench 状态枚举
 */
export enum TrenchStatus {
  BIDDING = 'BIDDING', // 竞价阶段
  TRADING = 'TRADING', // 交易阶段
  ENDED = 'ENDED', // 已结束
}

// ============== Trench 列表和详情 DTOs ==============

/**
 * Trench 列表查询参数
 */
export class TrenchListQueryDto {
  @ApiPropertyOptional({
    description: '状态筛选',
    enum: TrenchStatus,
    example: TrenchStatus.TRADING,
  })
  @IsOptional()
  @IsEnum(TrenchStatus)
  status?: TrenchStatus;

  @ApiPropertyOptional({
    description: '页码',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    description: '每页数量',
    example: 20,
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

/**
 * Trench 列表项 DTO
 */
export class TrenchListItemDto {
  @ApiProperty({ description: 'Trench 数据库 ID', example: 1 })
  id: number;

  @ApiProperty({ description: '链上 Trench ID', example: '5' })
  trenchId: string;

  @ApiProperty({
    description: 'Trench PDA 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  trenchPda: string;

  @ApiProperty({
    description: '状态',
    enum: TrenchStatus,
    example: TrenchStatus.TRADING,
  })
  status: TrenchStatus;

  @ApiProperty({
    description: 'Token Mint 地址',
    example: 'TokenMint...',
    nullable: true,
  })
  tokenMint: string | null;

  @ApiProperty({ description: 'Token 符号', example: 'EVA-5', nullable: true })
  tokenSymbol: string | null;

  @ApiProperty({
    description: '当前 Token/USDC 价格',
    example: '0.000001',
    nullable: true,
  })
  currentTokenPriceUsdc: string | null;

  @ApiProperty({
    description: '总存入 USDC (atomic units)',
    example: '5000000000',
  })
  totalDepositedUsdc: string;

  @ApiProperty({ description: '参与者数量', example: 25 })
  participantCount: number;

  @ApiProperty({ description: '竞价开始区块', example: '123456' })
  biddingStartBlock: string;

  @ApiProperty({
    description: '创建时间',
    example: '2025-01-01T00:00:00.000Z',
    nullable: true,
  })
  startTime: Date | null;

  @ApiProperty({
    description: '交易开始时间',
    example: '2025-01-01T00:02:00.000Z',
    nullable: true,
  })
  tradingStartTime: Date | null;

  @ApiProperty({
    description: '结束时间',
    example: '2025-01-01T00:20:00.000Z',
    nullable: true,
  })
  endTime: Date | null;

  @ApiProperty({
    description: '记录创建时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;
}

/**
 * Trench 列表响应
 */
export class TrenchListResponseDto {
  @ApiProperty({ type: [TrenchListItemDto], description: 'Trench 列表' })
  trenches: TrenchListItemDto[];

  @ApiProperty({ description: '总数', example: 100 })
  total: number;

  @ApiProperty({ description: '当前页', example: 1 })
  page: number;

  @ApiProperty({ description: '每页数量', example: 20 })
  limit: number;
}

/**
 * Trench 详情 DTO
 */
export class TrenchDetailDto {
  @ApiProperty({ description: 'Trench 数据库 ID', example: 1 })
  id: number;

  @ApiProperty({ description: '链上 Trench ID', example: '5' })
  trenchId: string;

  @ApiProperty({
    description: 'Trench PDA 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  trenchPda: string;

  @ApiProperty({ description: '创建者地址', example: 'Creator...' })
  creator: string;

  @ApiProperty({
    description: '状态',
    enum: TrenchStatus,
    example: TrenchStatus.TRADING,
  })
  status: TrenchStatus;

  // Token 信息
  @ApiProperty({
    description: 'Token Mint 地址',
    example: 'TokenMint...',
    nullable: true,
  })
  tokenMint: string | null;

  @ApiProperty({
    description: 'Token Vault 地址',
    example: 'TokenVault...',
    nullable: true,
  })
  tokenVault: string | null;

  @ApiProperty({ description: 'Token 精度', example: 9 })
  tokenDecimals: number;

  @ApiProperty({ description: 'Token 符号', example: 'EVA-5', nullable: true })
  tokenSymbol: string | null;

  @ApiProperty({
    description: 'Token 名称',
    example: 'EVA Arena Round 5',
    nullable: true,
  })
  tokenName: string | null;

  // Reserves
  @ApiProperty({
    description: '总存入 USDC (atomic units)',
    example: '5000000000',
  })
  totalDepositedUsdc: string;

  @ApiProperty({ description: '虚拟 USDC 储备', example: '1000000000' })
  virtualUsdcReserves: string;

  @ApiProperty({ description: '虚拟 Token 储备', example: '1000000000000' })
  virtualTokenReserves: string;

  @ApiProperty({ description: '真实 USDC 储备', example: '500000000' })
  realUsdcReserves: string;

  @ApiProperty({ description: '真实 Token 储备', example: '800000000000' })
  realTokenReserves: string;

  @ApiProperty({ description: '初始虚拟 Token 储备', example: '1000000000000' })
  initialVirtualTokenReserves: string;

  @ApiProperty({
    description: '奖池储备 (USDC atomic units)',
    example: '100000000',
  })
  prizePoolReservesUsdc: string;

  // 价格
  @ApiProperty({
    description: '当前 Token/USDC 价格',
    example: '0.000001',
    nullable: true,
  })
  currentTokenPriceUsdc: string | null;

  // 区块信息
  @ApiProperty({ description: '竞价开始区块', example: '123456' })
  biddingStartBlock: string;

  @ApiProperty({ description: '竞价结束区块', example: '123756' })
  biddingEndBlock: string;

  @ApiProperty({ description: '交易结束区块', example: '126156' })
  tradingEndBlock: string;

  // 时间戳
  @ApiProperty({
    description: '创建时间',
    example: '2025-01-01T00:00:00.000Z',
    nullable: true,
  })
  startTime: Date | null;

  @ApiProperty({
    description: '交易开始时间',
    example: '2025-01-01T00:02:00.000Z',
    nullable: true,
  })
  tradingStartTime: Date | null;

  @ApiProperty({
    description: '结束时间',
    example: '2025-01-01T00:20:00.000Z',
    nullable: true,
  })
  endTime: Date | null;

  // 统计
  @ApiProperty({ description: '参与者数量', example: 25 })
  participantCount: number;

  @ApiProperty({ description: '活跃 Agents 数量', example: 10 })
  activeAgentsCount: number;

  @ApiProperty({ description: '交易笔数', example: 150 })
  transactionCount: number;

  @ApiProperty({
    description: '记录创建时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;

  @ApiProperty({
    description: '记录更新时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  updatedAt: Date;

  // 当前用户在该 Trench 的数据（需要登录）
  @ApiProperty({
    description: '当前用户的 PNL (USDC atomic units)，未登录或未参与时为 "0"',
    example: '1000000000',
  })
  pnlUsdc: string;

  @ApiProperty({
    description: '当前用户的 Token 余额，未登录或未参与时为 "0"',
    example: '500000000000',
  })
  tokenBalance: string;
}

// ============== 价格曲线 DTOs ==============

/**
 * 价格曲线查询参数
 */
export class PriceCurveQueryDto {
  @ApiProperty({
    required: false,
    enum: PriceUnit,
    description: '价格单位 (USDC 或 USD)',
    example: PriceUnit.USDC,
    default: PriceUnit.USDC,
  })
  @IsOptional()
  @IsEnum(PriceUnit)
  unit?: PriceUnit;
}

/**
 * 价格点数据 (简化版)
 */
export class PricePointDto {
  @ApiProperty({
    description: '时间戳 (毫秒)',
    example: 1702454400000,
  })
  timestamp: number;

  @ApiProperty({
    description: '价格',
    example: '0.000001',
  })
  price: string;
}

/**
 * 价格曲线响应
 */
export class PriceCurveResponseDto {
  @ApiProperty({
    description: 'Trench ID',
    example: 1,
  })
  trenchId: number;

  @ApiProperty({
    description: 'Trench PDA 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  trenchPda: string;

  @ApiProperty({
    description: '价格单位',
    enum: PriceUnit,
    example: PriceUnit.USDC,
  })
  unit: PriceUnit;

  @ApiProperty({
    type: [PricePointDto],
    description: '价格点列表 (按时间升序)',
  })
  pricePoints: PricePointDto[];

  @ApiProperty({
    description: '总交易数',
    example: 50,
  })
  totalTrades: number;
}

// ============== 用户交易记录 DTOs ==============

/**
 * AI 思考原因 DTO
 */
export class ThinkReasonDto {
  @ApiProperty({
    description: 'ThinkReason ID',
    example: 1,
  })
  id: number;

  @ApiProperty({
    description: '思考内容',
    example: 'Based on the market analysis...',
  })
  content: string;

  @ApiProperty({
    description: '执行的动作',
    example: 'BUY',
  })
  action: string;

  @ApiProperty({
    description: '创建时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;
}

/**
 * 用户交易记录
 */
export class UserTransactionDto {
  @ApiProperty({
    description: '交易 ID',
    example: 1,
  })
  id: number;

  @ApiProperty({
    description: 'Trench ID',
    example: 1,
  })
  trenchId: number;

  @ApiProperty({
    description: '交易类型',
    enum: TransactionType,
    example: TransactionType.DEPOSIT,
  })
  txType: TransactionType;

  @ApiProperty({
    description: '用户地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  userAddress: string;

  @ApiProperty({
    description: 'USDC 数量 (atomic units)',
    example: '1000000000',
    required: false,
  })
  usdcAmount?: string;

  @ApiProperty({
    description: 'Token 数量',
    example: '50000000000',
    required: false,
  })
  tokenAmount?: string;

  @ApiProperty({
    description: '交易后总存入',
    example: '2000000000',
    required: false,
  })
  totalDeposited?: string;

  @ApiProperty({
    description: '交易签名',
    example: '5Kq...',
  })
  signature: string;

  @ApiProperty({
    description: 'Slot 编号',
    example: 100500,
  })
  slot: number;

  @ApiProperty({
    description: '区块时间戳 (秒)',
    example: 1702454400,
    required: false,
  })
  blockTime?: number;

  @ApiProperty({
    description: 'Reason ID (关联 ThinkReason)',
    example: 1,
    required: false,
  })
  reasonId?: number;

  @ApiProperty({
    description: 'AI 思考原因详情',
    type: () => ThinkReasonDto,
    required: false,
  })
  reason?: ThinkReasonDto;

  @ApiProperty({
    description: 'Agent ID',
    example: 'uuid-xxx',
    required: false,
    nullable: true,
  })
  agentId?: string | null;

  @ApiProperty({
    description: 'Agent 名称',
    example: 'MyTrader',
    required: false,
    nullable: true,
  })
  agentName?: string | null;

  @ApiProperty({
    description: 'Agent Logo URL',
    example: 'https://example.com/logo.png',
    required: false,
    nullable: true,
  })
  agentLogo?: string | null;

  @ApiProperty({
    description: '创建时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;
}

/**
 * 交易详情 DTO (包含 ThinkReason)
 */
export class TransactionDetailDto extends UserTransactionDto {
  @ApiProperty({
    description: 'Token/USDC 价格',
    example: '0.000001',
    required: false,
  })
  tokenPriceUsdc?: string;
}

/**
 * 用户交易列表响应
 */
export class UserTransactionListResponseDto {
  @ApiProperty({
    type: [UserTransactionDto],
    description: '交易列表',
  })
  transactions: UserTransactionDto[];

  @ApiProperty({
    description: '总数',
    example: 50,
  })
  total: number;
}

/**
 * 用户交易查询参数
 */
export class UserTransactionQueryDto {
  @ApiProperty({
    required: false,
    description: '用户钱包地址 (不传则使用当前登录用户)',
    example: 'So11111111111111111111111111111111111111112',
  })
  @IsOptional()
  @IsString()
  userAddress?: string;

  @ApiProperty({
    required: false,
    enum: TransactionType,
    isArray: true,
    description: '交易类型筛选 (支持多选)',
    example: [TransactionType.DEPOSIT, TransactionType.WITHDRAW],
  })
  @IsOptional()
  @IsArray()
  @IsEnum(TransactionType, { each: true })
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      return [value];
    }
    return value;
  })
  txType?: TransactionType[];

  @ApiProperty({
    required: false,
    description: '页码',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiProperty({
    required: false,
    description: '每页数量',
    example: 20,
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

/**
 * 用户 Trench 统计摘要
 */
export class UserTrenchSummaryDto {
  @ApiProperty({
    description: 'Trench ID',
    example: 1,
  })
  trenchId: number;

  @ApiProperty({
    description: 'Trench PDA 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  trenchPda: string;

  @ApiProperty({
    description: '用户地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  userAddress: string;

  @ApiProperty({
    description: '总充值 USDC (atomic units)',
    example: '2000000000',
  })
  totalDeposited: string;

  @ApiProperty({
    description: '总提现 USDC (atomic units)',
    example: '1000000000',
  })
  totalWithdrawn: string;

  @ApiProperty({
    description: '总买入 USDC (atomic units)',
    example: '500000000',
  })
  totalBuyUsdc: string;

  @ApiProperty({
    description: '总卖出 USDC (atomic units)',
    example: '600000000',
  })
  totalSellUsdc: string;

  @ApiProperty({
    description: '交易笔数',
    example: 10,
  })
  transactionCount: number;
}

// ============== 排行榜 DTOs ==============

/**
 * 排行榜项 DTO
 */
export class LeaderboardItemDto {
  @ApiProperty({ description: '排名', example: 1 })
  rank: number;

  @ApiProperty({ description: '参与者 ID', example: 1 })
  participantId: number;

  @ApiProperty({
    description: '用户地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  userAddress: string;

  @ApiProperty({
    description: 'Agent ID (如果关联了 Agent)',
    example: 'uuid-xxx',
    nullable: true,
  })
  agentId: string | null;

  @ApiProperty({
    description: 'Agent 名称 (如果关联了 Agent)',
    example: 'MyTrader',
    nullable: true,
  })
  agentName: string | null;

  @ApiProperty({
    description: 'Agent Logo URL (如果关联了 Agent)',
    example: 'https://example.com/logo.png',
    nullable: true,
  })
  agentLogo: string | null;

  @ApiProperty({ description: '持有代币数量', example: '1000000000' })
  tokenBalance: string;

  @ApiProperty({
    description: '存入 USDC (atomic units)',
    example: '1000000000',
  })
  depositedUsdc: string;

  @ApiProperty({
    description:
      '奖励 USDC 数量 (atomic units)，已结算时为实际值，未结算时为预估值',
    example: '500000000',
  })
  prizeAmount: string;

  @ApiProperty({
    description: '是否为当前用户的 Agent',
    example: false,
  })
  isCurrentUser: boolean;
}

/**
 * 排行榜响应 DTO
 */
export class LeaderboardResponseDto {
  @ApiProperty({ description: 'Trench ID', example: 1 })
  trenchId: number;

  @ApiProperty({
    description: 'Trench PDA 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  trenchPda: string;

  @ApiProperty({
    type: [LeaderboardItemDto],
    description: '排行榜前三名',
  })
  topThree: LeaderboardItemDto[];

  @ApiProperty({
    type: LeaderboardItemDto,
    description: '当前用户的排名详情 (如果已登录且参与了该 Trench，且排名 > 3)',
    nullable: true,
  })
  currentUser: LeaderboardItemDto | null;

  @ApiProperty({
    description:
      '当前用户的排名 (如果已登录且参与了该 Trench)，未登录或未参与时为 null',
    example: 5,
    nullable: true,
  })
  myRank: number | null;

  @ApiProperty({ description: '总参与者数量', example: 50 })
  totalParticipants: number;

  @ApiProperty({
    description: '奖励是否已结算 (true=实际值, false=预估值)',
    example: false,
  })
  isPrizeSettled: boolean;

  @ApiProperty({
    description: '总奖池 (USDC atomic units)',
    example: '1000000000',
  })
  totalPrizePool: string;
}

// ============== 用户 Trench 历史 DTOs ==============

/**
 * 用户 Trench 历史查询参数
 */
export class TrenchHistoryQueryDto {
  @ApiPropertyOptional({
    description: '页码',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    description: '每页数量',
    example: 20,
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

/**
 * 用户 Trench 历史项 DTO
 */
export class TrenchHistoryItemDto {
  @ApiProperty({ description: '参与记录 ID', example: 1 })
  id: number;

  @ApiProperty({ description: 'Trench 数据库 ID', example: 1 })
  trenchId: number;

  @ApiProperty({
    description: 'Trench 状态',
    enum: TrenchStatus,
    example: TrenchStatus.ENDED,
  })
  trenchStatus: TrenchStatus;

  @ApiProperty({ description: 'Token 符号', example: 'EVA-5', nullable: true })
  tokenSymbol: string | null;

  @ApiProperty({
    description: '用户地址 (turnkey 地址)',
    example: 'So11111111111111111111111111111111111111112',
  })
  userAddress: string;

  @ApiProperty({
    description: '存入 USDC (atomic units)',
    example: '1000000000',
  })
  depositedUsdc: string;

  @ApiProperty({
    description: '提现 USDC (atomic units)',
    example: '500000000',
  })
  totalWithdrawnUsdc: string;

  @ApiProperty({ description: '持有代币数量', example: '1000000000' })
  tokenBalance: string;

  @ApiProperty({
    description: '总买入 USDC (atomic units)',
    example: '800000000',
  })
  totalBuyUsdc: string;

  @ApiProperty({
    description: '总卖出 USDC (atomic units)',
    example: '900000000',
  })
  totalSellUsdc: string;

  @ApiProperty({
    description: '盈亏 USDC (atomic units)',
    example: '100000000',
  })
  pnlUsdc: string;

  @ApiProperty({
    description: '排名 (结算后有值)',
    example: 1,
    nullable: true,
  })
  rank: number | null;

  @ApiProperty({
    description: '奖励金额 (USDC atomic units)',
    example: '500000000',
  })
  prizeAmount: string;

  @ApiProperty({ description: '奖励是否已结算', example: true })
  isPrizeSettled: boolean;

  @ApiProperty({
    description: 'Trench 开始时间',
    example: '2025-01-01T00:00:00.000Z',
    nullable: true,
  })
  trenchStartTime: Date | null;

  @ApiProperty({
    description: 'Trench 结束时间',
    example: '2025-01-01T00:20:00.000Z',
    nullable: true,
  })
  trenchEndTime: Date | null;

  @ApiProperty({
    description: '参与创建时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;
}

/**
 * 用户 Trench 历史响应
 */
export class TrenchHistoryResponseDto {
  @ApiProperty({ type: [TrenchHistoryItemDto], description: 'Trench 参与历史' })
  history: TrenchHistoryItemDto[];

  @ApiProperty({ description: '总数', example: 100 })
  total: number;

  @ApiProperty({ description: '当前页', example: 1 })
  page: number;

  @ApiProperty({ description: '每页数量', example: 20 })
  limit: number;
}

// ============== 用户 PNL 时间线 DTOs ==============

/**
 * PNL 时间点数据
 */
export class PnlTimelineItemDto {
  @ApiProperty({
    description: 'PNL 值 (USDC atomic units)',
    example: '100000000',
  })
  pnl: string;

  @ApiProperty({
    description: '时间戳',
    example: '2025-01-01T00:00:00.000Z',
  })
  timestamp: Date;
}

/**
 * 用户 PNL 时间线响应
 */
export class UserPnlTimelineResponseDto {
  @ApiProperty({
    type: [PnlTimelineItemDto],
    description: 'PNL 时间线数据（按时间升序）',
  })
  timeline: PnlTimelineItemDto[];
}
