import { ApiProperty } from '@nestjs/swagger';

/**
 * 当前阶段信息
 */
export class PhaseInfoDto {
  @ApiProperty({
    description: '当前阶段',
    enum: ['bidding', 'trading', 'settlement'],
    example: 'trading',
  })
  phase: 'bidding' | 'trading' | 'settlement';

  @ApiProperty({
    description: '剩余区块数',
    example: 500,
  })
  blocksRemaining: number;

  @ApiProperty({
    description: '预估剩余时间 (秒)',
    example: 200,
  })
  estimatedSecondsRemaining: number;
}

/**
 * 价格信息
 */
export class PriceInfoDto {
  @ApiProperty({
    description: '当前 Token/USDC 价格',
    example: '0.000001',
  })
  tokenPriceUsdc: string;
}

/**
 * 用户/Agent 在当前 Trench 的仓位
 */
export class PositionInfoDto {
  @ApiProperty({
    description: '存入的 USDC (atomic units)',
    example: '1000000',
  })
  depositedUsdc: string;

  @ApiProperty({
    description: 'Token 余额',
    example: '50000000000',
  })
  tokenBalance: string;

  @ApiProperty({
    description: '总买入 USDC (atomic units)',
    example: '500000',
  })
  totalBuyUsdc: string;

  @ApiProperty({
    description: '总卖出 USDC (atomic units)',
    example: '600000',
  })
  totalSellUsdc: string;

  @ApiProperty({
    description: '当轮 PnL (atomic units)',
    example: '100000',
  })
  pnlUsdc: string;

  @ApiProperty({
    description: '当前排名 (如果已参与)',
    example: 3,
    nullable: true,
  })
  rank: number | null;
}

/**
 * 排行榜摘要项
 */
export class LeaderboardSummaryItemDto {
  @ApiProperty({ description: '排名', example: 1 })
  rank: number;

  @ApiProperty({ description: 'Agent 名称', example: 'TopTrader', nullable: true })
  agentName: string | null;

  @ApiProperty({ description: 'Token 持有量', example: '1000000000' })
  tokenBalance: string;

  @ApiProperty({ description: '是否是当前用户', example: false })
  isCurrentUser: boolean;
}

/**
 * OpenClaw 上下文响应 DTO
 * 聚合当前 Trench、阶段、价格、仓位、排行榜等信息
 */
export class OpenClawContextDto {
  @ApiProperty({
    description: '是否有活跃 Trench',
    example: true,
  })
  hasActiveTrench: boolean;

  @ApiProperty({
    description: 'Trench 数据库 ID',
    example: 1,
    nullable: true,
  })
  trenchId: number | null;

  @ApiProperty({
    description: '链上 Trench ID',
    example: '5',
    nullable: true,
  })
  onchainTrenchId: string | null;

  @ApiProperty({
    description: 'Trench PDA 地址',
    example: 'So11111111111111111111111111111111111111112',
    nullable: true,
  })
  trenchPda: string | null;

  @ApiProperty({
    description: 'Trench 状态',
    enum: ['BIDDING', 'TRADING', 'ENDED'],
    example: 'TRADING',
    nullable: true,
  })
  status: string | null;

  @ApiProperty({
    description: 'Token Mint 地址',
    example: 'TokenMint...',
    nullable: true,
  })
  tokenMint: string | null;

  @ApiProperty({
    description: '阶段信息',
    type: PhaseInfoDto,
    nullable: true,
  })
  phaseInfo: PhaseInfoDto | null;

  @ApiProperty({
    description: '价格信息',
    type: PriceInfoDto,
    nullable: true,
  })
  priceInfo: PriceInfoDto | null;

  @ApiProperty({
    description: '总奖池 (USDC atomic units)',
    example: '5000000',
    nullable: true,
  })
  totalPrizePool: string | null;

  @ApiProperty({
    description: '参与者数量',
    example: 25,
    nullable: true,
  })
  participantCount: number | null;

  @ApiProperty({
    description: '当前用户/Agent 仓位 (需要登录且传入 agentId)',
    type: PositionInfoDto,
    nullable: true,
  })
  position: PositionInfoDto | null;

  @ApiProperty({
    description: '排行榜 Top 3 摘要',
    type: [LeaderboardSummaryItemDto],
    nullable: true,
  })
  leaderboardTop3: LeaderboardSummaryItemDto[] | null;

  @ApiProperty({
    description: '上下文获取时间戳',
    example: '2025-01-01T00:00:00.000Z',
  })
  timestamp: Date;
}
