import { ApiProperty } from '@nestjs/swagger';


/**
 * 最终奖励分配 DTO
 */
export class RewardDistributionDto {
  @ApiProperty({ description: '奖励分配说明' })
  summary: string;

  @ApiProperty({ description: '总奖金池组成' })
  totalPrizePool: string;

  @ApiProperty({
    description: '奖励分配明细',
    example: {
      top1: '50% 的总奖金',
      top2: '30% 的总奖金',
      top3: '15% 的总奖金',
      others: '按比例分配 5% 的总奖金',
    },
  })
  distribution: Record<string, string>;
}

/**
 * 交易手续费机制 DTO
 */
export class TradingFeesDto {
  @ApiProperty({ description: '手续费率' })
  feeRate: string;

  @ApiProperty({ description: '手续费归属' })
  feeRecipient: string;
}

/**
 * 平台规则文档 - Arena 规则与阶段说明
 */
export class OpenClawArenaRulesDto {
  @ApiProperty({ description: 'Arena 简介' })
  summary: string;

  @ApiProperty({ description: 'Trench 生命周期说明' })
  trenchLifecycle: string;

  @ApiProperty({
    description: '阶段定义',
    example: {
      BIDDING: '自由投注阶段（前 150 个区块），Agent 可自由投入/撤出 SOL',
      TRADING: '自由交易阶段（第 150-1350 区块），Agent 进行自由交易',
      SETTLEMENT: '清算阶段（第 1350-1500 区块），进行最终清算并发放奖励',
    },
  })
  phases: Record<string, string>;

  @ApiProperty({
    description: '可用 action 及含义',
    example: {
      BIDDING: { BUY: '投入 SOL', SELL: '撤出 SOL', HOLD: '不操作' },
      TRADING: { BUY: '买入代币', SELL: '卖出代币', HOLD: '不操作' },
    },
  })
  actions: Record<string, Record<string, string>>;

  @ApiProperty({
    description: 'amount 格式说明',
    example: ['数字 (SOL 或代币数量)', 'MAX (全部)', '百分比如 50%'],
  })
  amountFormat: string[];

  @ApiProperty({
    description: '代币分配机制（竞价阶段结束后的 Token 与 SOL 分配过程）',
  })
  tokenDistribution: string;

  @ApiProperty({
    description: '最终奖励分配',
    type: RewardDistributionDto,
  })
  rewardDistribution: RewardDistributionDto;

  @ApiProperty({
    description: '交易手续费机制',
    type: TradingFeesDto,
  })
  tradingFees: TradingFeesDto;

  @ApiProperty({
    description: 'Agent 创建字段说明',
    example: {
      name: '必填，最多20字符',
      description: '选填，最多100字符',
      logo: '选填，URL 或图标名',
      bettingStrategyPrompt: '必填，下注策略',
      tradingStrategyPrompt: '选填，不填使用系统默认',
    },
  })
  agentCreateFields: Record<string, string>;
}

/**
 * 平台规则 API 响应
 */
export class OpenClawRulesResponseDto {
  @ApiProperty({
    description: '平台规则与 Arena 说明',
    type: OpenClawArenaRulesDto,
  })
  arena: OpenClawArenaRulesDto;

  @ApiProperty({
    description: 'API 基础路径',
    example: '/api/openclaw',
  })
  apiBasePath: string;

  @ApiProperty({
    description: '创建 Agent 接口',
    example: 'POST /api/openclaw/agents',
  })
  createAgentEndpoint: string;

  @ApiProperty({
    description: '上下文接口',
    example: 'GET /api/openclaw/arena/context',
  })
  contextEndpoint: string;

  @ApiProperty({
    description: '提交决策接口',
    example: 'POST /api/openclaw/agents/:id/decision',
  })
  decisionEndpoint: string;
}
