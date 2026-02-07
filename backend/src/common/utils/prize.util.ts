import BigNumber from 'bignumber.js';

/**
 * 奖励分配比例配置
 * - Top 1: 50%
 * - Top 2: 30%
 * - Top 3: 15%
 * - 剩余 holders: 5% (按持有量比例)
 */
const TOP_PRIZES = [
  { rank: 1, percentage: 0.5 }, // 50%
  { rank: 2, percentage: 0.3 }, // 30%
  { rank: 3, percentage: 0.15 }, // 15%
];
const REMAINING_PERCENTAGE = 0.05; // 5% 给剩余 holders

export interface PrizeParticipant {
  id: number;
  tokenBalance: string;
}

export interface PrizeDistributionResult {
  prizeMap: Map<number, string>;
}

/**
 * 计算奖励分配
 * 纯函数，可复用于预估奖励和实际分配
 *
 * 分配规则：
 * - Top 1: 50%
 * - Top 2: 30%
 * - Top 3: 15%
 * - 剩余 holders: 5% (按持有量比例)
 *
 * @param totalPrizePool - 总奖池金额 (lamports 字符串)
 * @param participants - 按 tokenBalance 降序排列的参与者列表
 * @returns prizeMap: participantId -> prizeAmount 的映射
 */
export function calculatePrizeDistributionUtil(
  totalPrizePool: string,
  participants: PrizeParticipant[],
): PrizeDistributionResult {
  const prizeMap = new Map<number, string>();
  const totalPool = new BigNumber(totalPrizePool);

  if (totalPool.isZero() || participants.length === 0) {
    return { prizeMap };
  }

  // 确保参与者按 tokenBalance 降序排列
  const sortedParticipants = [...participants].sort((a, b) => {
    const balanceA = new BigNumber(a.tokenBalance || '0');
    const balanceB = new BigNumber(b.tokenBalance || '0');
    return balanceB.comparedTo(balanceA);
  });

  // 分配 Top 3 奖励
  for (let i = 0; i < Math.min(3, sortedParticipants.length); i++) {
    const participant = sortedParticipants[i];
    const prizeAmount = totalPool
      .multipliedBy(TOP_PRIZES[i].percentage)
      .integerValue(BigNumber.ROUND_DOWN);

    if (prizeAmount.isGreaterThan(0)) {
      prizeMap.set(participant.id, prizeAmount.toFixed(0));
    }
  }

  // 分配剩余 5% 给其他 holders（按持有量比例）
  if (sortedParticipants.length > 3) {
    const remainingParticipants = sortedParticipants.slice(3);
    const remainingPrizePool = totalPool.multipliedBy(REMAINING_PERCENTAGE);

    // 计算剩余 holders 的总 token 持有量
    const totalRemainingTokens = remainingParticipants.reduce(
      (sum, p) => sum.plus(new BigNumber(p.tokenBalance || '0')),
      new BigNumber(0),
    );

    if (!totalRemainingTokens.isZero()) {
      for (const participant of remainingParticipants) {
        const tokenBalance = new BigNumber(participant.tokenBalance || '0');
        const share = tokenBalance.dividedBy(totalRemainingTokens);
        const prizeAmount = remainingPrizePool
          .multipliedBy(share)
          .integerValue(BigNumber.ROUND_DOWN);

        if (prizeAmount.isGreaterThan(0)) {
          prizeMap.set(participant.id, prizeAmount.toFixed(0));
        }
      }
    }
  }

  return { prizeMap };
}
