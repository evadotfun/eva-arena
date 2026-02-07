import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

/**
 * Agent 面板概览数据
 */
export class AgentPanelDto {
  @ApiProperty({
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  id: string;

  @ApiProperty({
    description: 'Agent 名称',
    example: 'My Trading Agent',
  })
  name: string;

  @ApiProperty({
    description: 'Agent Logo',
    example: 'https://example.com/logo.png',
    required: false,
  })
  logo?: string;

  @ApiProperty({
    description: 'Agent 状态',
    enum: ['ACTIVE', 'PAUSED', 'WAITING'],
    example: 'ACTIVE',
  })
  status: string;

  @ApiProperty({
    description: '总充值 SOL',
    example: 10.0,
  })
  totalDeposited: number;

  @ApiProperty({
    description: '已提现 SOL',
    example: 5.0,
  })
  totalWithdrawn: number;

  @ApiProperty({
    description: '总 PnL (SOL)',
    example: 0.5,
  })
  totalPnl: number;

  @ApiProperty({
    description: '当前轮次 PnL (lamports 字符串)，预估或已结算',
    example: '1000000000',
    required: false,
  })
  roundPnl?: string;

  @ApiProperty({
    description: 'Turnkey 地址',
    example: '0x9876543210fedcba9876543210fedcba98765432',
  })
  turnkeyAddress: string;
}

/**
 * Trench 状态枚举 (对应游戏阶段)
 */
export enum TrenchStatus {
  BIDDING = 'BIDDING', // 竞拍阶段
  TRADING = 'TRADING', // 交易阶段
  ENDED = 'ENDED', // 结算阶段
}

/**
 * Agent 参与的 Trench 信息
 */
export class AgentTrenchDto {
  @ApiProperty({
    description: 'Trench ID (数据库)',
    example: 1,
  })
  id: number;

  @ApiProperty({
    description: 'Trench ID (链上)',
    example: '1',
  })
  trenchId: string;

  @ApiProperty({
    description: 'Trench PDA 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  trenchPda: string;

  @ApiProperty({
    description: 'Token Mint 地址',
    example: 'So11111111111111111111111111111111111111112',
    required: false,
  })
  tokenMint?: string;

  @ApiProperty({
    description: 'Trench 状态',
    enum: TrenchStatus,
    example: TrenchStatus.TRADING,
  })
  status: TrenchStatus;

  @ApiProperty({
    description: '竞拍阶段开始区块',
    example: 100000,
  })
  biddingStartBlock: number;

  @ApiProperty({
    description: '竞拍阶段结束区块',
    example: 100300,
  })
  biddingEndBlock: number;

  @ApiProperty({
    description: '交易阶段结束区块',
    example: 102700,
  })
  tradingEndBlock: number;

  @ApiProperty({
    description: '开始时间',
    example: '2025-01-01T00:00:00.000Z',
    required: false,
  })
  startTime?: Date;

  @ApiProperty({
    description: '创建时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;

  // Agent 在此 Trench 中的参与信息
  @ApiProperty({
    description: '存入 USDC 数量 (atomic units)',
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
    description: 'PnL (USDC atomic units)',
    example: '100000',
  })
  pnlUsdc: string;

  @ApiProperty({
    description: '是否已领取',
    example: false,
  })
  isClaimed: boolean;

  @ApiProperty({
    description: '交易笔数',
    example: 5,
  })
  transactionCount: number;
}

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
 * 交易记录
 */
export class TransactionDto {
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
    example: TransactionType.BUY,
  })
  txType: TransactionType;

  @ApiProperty({
    description: '用户地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  userAddress: string;

  @ApiProperty({
    description: 'USDC 数量 (atomic units)',
    example: '1000000',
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
    description: 'Agent 推理思维链',
    example: '1. 分析市场数据...\n2. 检测到上涨趋势...',
    required: false,
  })
  reasoningChain?: string;

  @ApiProperty({
    description: 'Agent 推理输出',
    example: '建议买入，因为...',
    required: false,
  })
  reasoningOutput?: string;

  @ApiProperty({
    description: 'Agent 执行动作',
    example: 'BUY',
    required: false,
  })
  reasoningAction?: string;

  @ApiProperty({
    description: '创建时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  createdAt: Date;
}

/**
 * Trench 列表响应
 */
export class AgentTrenchListResponseDto {
  @ApiProperty({
    type: [AgentTrenchDto],
    description: 'Trench 列表',
  })
  trenches: AgentTrenchDto[];

  @ApiProperty({
    description: '总数',
    example: 10,
  })
  total: number;
}

/**
 * Trench 详情响应 (包含交易列表)
 */
export class AgentTrenchDetailResponseDto extends AgentTrenchDto {
  @ApiProperty({
    type: [TransactionDto],
    description: '交易列表',
  })
  transactions: TransactionDto[];
}

/**
 * 交易列表响应
 */
export class TransactionListResponseDto {
  @ApiProperty({
    type: [TransactionDto],
    description: '交易列表',
  })
  transactions: TransactionDto[];

  @ApiProperty({
    description: '总数',
    example: 50,
  })
  total: number;
}

/**
 * Trench 查询参数
 */
export class AgentTrenchQueryDto {
  @ApiProperty({
    required: false,
    enum: TrenchStatus,
    description: '按 Trench 状态筛选',
    example: TrenchStatus.TRADING,
  })
  @IsOptional()
  @IsEnum(TrenchStatus)
  status?: TrenchStatus;

  @ApiProperty({
    required: false,
    description: '页码',
    example: 1,
    default: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @ApiProperty({
    required: false,
    description: '每页数量',
    example: 10,
    default: 10,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  limit?: number;
}

/**
 * 交易查询参数
 */
export class TransactionQueryDto {
  @ApiProperty({
    required: false,
    description: 'Trench ID',
    example: 1,
  })
  @IsOptional()
  @IsInt()
  trenchId?: number;

  @ApiProperty({
    required: false,
    enum: TransactionType,
    description: '交易类型',
    example: TransactionType.BUY,
  })
  @IsOptional()
  @IsEnum(TransactionType)
  txType?: TransactionType;

  @ApiProperty({
    required: false,
    description: '页码',
    example: 1,
    default: 1,
  })
  @IsOptional()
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
  @IsInt()
  @Min(1)
  limit?: number;
}

/**
 * 充值请求
 */
export class AgentDepositDto {
  @ApiProperty({
    description: '充值金额 (SOL)',
    example: 1.0,
  })
  @IsNotEmpty()
  @IsNumber()
  @Min(0.001)
  amount: number;

  @ApiProperty({
    description: '充值交易 Hash',
    example: '5Kq...',
  })
  @IsNotEmpty()
  @IsString()
  txHash: string;

  @ApiProperty({
    description: '来源地址',
    example: '0x...',
  })
  @IsNotEmpty()
  @IsString()
  fromAddress: string;
}

/**
 * 提款请求
 */
export class AgentWithdrawDto {
  @ApiProperty({
    description: '提款金额 (lamports)',
    example: 1000000000,
  })
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  amount: number;
}

/**
 * 提款响应
 */
export class AgentWithdrawResponseDto {
  @ApiProperty({
    description: '是否成功',
    example: true,
  })
  success: boolean;

  @ApiProperty({
    description: '交易 Hash',
    example: '5Kq...',
    required: false,
  })
  txHash?: string;

  @ApiProperty({
    description: '提款后余额',
    example: 0.5,
  })
  balanceAfter: number;

  @ApiProperty({
    description: '错误信息',
    required: false,
  })
  error?: string;
}

/**
 * 可回收租金的 Token Account 信息
 */
export class ReclaimableTokenAccountDto {
  @ApiProperty({
    description: 'Token Account 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  tokenAccount: string;

  @ApiProperty({
    description: 'Token Mint 地址',
    example: 'So11111111111111111111111111111111111111112',
  })
  tokenMint: string;

  @ApiProperty({
    description: 'Trench ID (链上)',
    example: '1',
  })
  trenchId: string;

  @ApiProperty({
    description: '可回收租金 (lamports)',
    example: '2039280',
  })
  rentLamports: string;

  @ApiProperty({
    description: '当前代币余额',
    example: '1000000',
    required: false,
  })
  tokenBalance?: string;

  @ApiProperty({
    description: '是否需要先 burn 代币',
    example: true,
    required: false,
  })
  needsBurn?: boolean;
}

/**
 * 租金回收响应
 */
export class ReclaimRentResponseDto {
  @ApiProperty({
    description: '是否成功',
    example: true,
  })
  success: boolean;

  @ApiProperty({
    description: '已回收的 Token Account 数量',
    example: 5,
  })
  closedAccountsCount: number;

  @ApiProperty({
    description: '已销毁代币的账户数量',
    example: 3,
    required: false,
  })
  burnedAccountsCount?: number;

  @ApiProperty({
    description: '总回收租金 (lamports)',
    example: '10196400',
  })
  totalRentReclaimed: string;

  @ApiProperty({
    description: '交易 Hash 列表',
    example: ['5Kq...', '6Lm...'],
    type: [String],
  })
  txHashes: string[];

  @ApiProperty({
    description: '回收后余额 (SOL)',
    example: 1.5,
  })
  balanceAfter: number;

  @ApiProperty({
    description: '错误信息',
    required: false,
  })
  error?: string;
}

/**
 * 预览可回收租金响应
 */
export class PreviewReclaimRentResponseDto {
  @ApiProperty({
    description: '可回收的 Token Account 列表',
    type: [ReclaimableTokenAccountDto],
  })
  reclaimableAccounts: ReclaimableTokenAccountDto[];

  @ApiProperty({
    description: '总可回收租金 (lamports)',
    example: '10196400',
  })
  totalRentReclaimable: string;

  @ApiProperty({
    description: '预估 Gas 费用 (lamports)',
    example: '50000',
  })
  estimatedGasFee: string;
}
