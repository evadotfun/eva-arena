import { Injectable, Logger } from '@nestjs/common';
import BigNumber from 'bignumber.js';

import { calculatePrizeDistributionUtil } from '../common/utils/prize.util';
import { DatabaseService } from '../database/database.service';
import { EventBusChannel, EventBusService } from '../realtime';
import {
  LeaderboardItemEventDto,
  PriceUpdateEventDto,
  TransactionEventDto,
  TrenchUpdateEventDto,
} from '../trench/dto/ws-events.dto';
import { TransactionEventData } from './types';

/**
 * EVA Event Emitter Service
 * 负责通过 Redis EventBus 发布 WebSocket 事件
 */
@Injectable()
export class EvaEventEmitterService {
  private readonly logger = new Logger(EvaEventEmitterService.name);

  constructor(
    private readonly prisma: DatabaseService,
    private readonly eventBus: EventBusService,
  ) {}

  /**
   * 发布 Trench 状态更新事件（增量更新）
   * 直接使用事件处理器传入的数据，避免数据库查询
   * @param onChainTrenchId 链上 trenchId (用于 WebSocket 房间)
   * @param trenchPda trench PDA 地址
   * @param updates 更新数据
   * @param broadcast 是否广播给所有客户端（新 Trench 创建时为 true）
   */
  async emitTrenchUpdate(
    onChainTrenchId: number,
    trenchPda: string,
    updates: {
      status?: string;
      realUsdcReserves?: string;
      prizePoolReserves?: string;
      activeAgentsCount?: number;
      tokenPriceUsdc?: string | null;
      totalDepositedUsdc?: string;
      // 新 Trench 创建时的额外字段
      isNew?: boolean;
      creator?: string;
      tokenMint?: string;
      tokenSymbol?: string;
      tokenName?: string;
      startTime?: Date;
    },
    broadcast = false,
  ) {
    try {
      const updateData: TrenchUpdateEventDto = {
        trenchId: onChainTrenchId,
        trenchPda,
        ...updates,
      };

      await this.eventBus.publish(EventBusChannel.TRENCH_UPDATE, {
        trenchId: onChainTrenchId,
        data: updateData,
        broadcast, // 标记是否需要广播
      });

      const logPrefix = broadcast
        ? '[Publish] trenchUpdate (broadcast)'
        : '[Publish] trenchUpdate';
      this.logger.log(
        `${logPrefix} trenchId=${onChainTrenchId} data=${JSON.stringify(updates)}`,
      );
    } catch (error) {
      this.logger.error(`Failed to emit trench update: ${error.message}`);
    }
  }

  /**
   * 发布价格更新事件
   * @param onChainTrenchId 链上 trenchId (用于 WebSocket 房间)
   */
  async emitPriceUpdate(
    onChainTrenchId: number,
    trenchPda: string,
    priceUsdc: string | null,
    blockTime?: number | null,
  ) {
    try {
      const priceData: PriceUpdateEventDto = {
        trenchId: onChainTrenchId,
        trenchPda,
        timestamp: blockTime ? blockTime * 1000 : Date.now(),
        priceUsdc: priceUsdc || '0',
      };

      await this.eventBus.publish(EventBusChannel.PRICE_UPDATE, {
        trenchId: onChainTrenchId,
        data: priceData,
      });

      this.logger.log(
        `[Publish] priceUpdate trenchId=${onChainTrenchId} priceUsdc=${priceUsdc}`,
      );
    } catch (error) {
      this.logger.error(`Failed to emit price update: ${error.message}`);
    }
  }

  /**
   * 发布交易事件
   * @param onChainTrenchId 链上 trenchId (用于 WebSocket 房间)
   */
  async emitTransactionEvent(
    onChainTrenchId: number,
    txData: TransactionEventData,
  ) {
    try {
      const transactionData: TransactionEventDto = {
        id: txData.id,
        trenchId: onChainTrenchId,
        txType: txData.txType,
        userAddress: txData.userAddress,
        usdcAmount: txData.usdcAmount,
        tokenAmount: txData.tokenAmount,
        totalDeposited: txData.totalDeposited,
        tokenPriceUsdc: txData.tokenPriceUsdc,
        signature: txData.signature,
        slot: Number(txData.slot),
        blockTime: txData.blockTime ? Number(txData.blockTime) : null,
        createdAt: txData.createdAt,
      };

      await this.eventBus.publish(EventBusChannel.TRANSACTION, {
        trenchId: onChainTrenchId,
        data: transactionData,
      });

      this.logger.log(
        `[Publish] transaction trenchId=${onChainTrenchId} txType=${txData.txType} user=${txData.userAddress.slice(0, 8)}... usdc=${txData.usdcAmount} token=${txData.tokenAmount}`,
      );
    } catch (error) {
      this.logger.error(`Failed to emit transaction event: ${error.message}`);
    }
  }

  /**
   * 发布排行榜更新事件
   * 包含头像、预估奖励、分配比例等完整信息
   * @param onChainTrenchId 链上 trenchId (用于 WebSocket 房间)
   * @param trenchPda trench PDA 地址
   * @param dbTrenchId 数据库主键 id (用于查询)
   */
  async emitLeaderboardUpdate(
    onChainTrenchId: number,
    trenchPda: string,
    dbTrenchId: number,
  ) {
    try {
      const trench = await this.prisma.trench.findUnique({
        where: { id: dbTrenchId },
        select: { prizePoolReservesUsdc: true },
      });

      const participants = await this.prisma.trenchParticipant.findMany({
        where: { trenchId: dbTrenchId },
        include: {
          agent: {
            select: {
              name: true,
              logo: true,
            },
          },
        },
      });

      // 按 tokenBalance 从大到小排序
      const sortedParticipants = participants.sort((a, b) => {
        const balanceA = new BigNumber(a.tokenBalance || '0');
        const balanceB = new BigNumber(b.tokenBalance || '0');
        return balanceB.comparedTo(balanceA);
      });

      // 计算总 token 余额
      const totalTokenBalance = sortedParticipants.reduce(
        (sum, p) => sum.plus(new BigNumber(p.tokenBalance || '0')),
        new BigNumber(0),
      );

      // 获取奖池并计算预估奖励分配
      const totalPrizePool = trench?.prizePoolReservesUsdc || '0';
      const { prizeMap } = calculatePrizeDistributionUtil(
        totalPrizePool,
        sortedParticipants.map((p) => ({
          id: p.id,
          tokenBalance: p.tokenBalance,
        })),
      );

      // 获取前三名
      const topThree: LeaderboardItemEventDto[] = sortedParticipants
        .slice(0, 3)
        .map((p, idx) => {
          // 计算分配比例
          const tokenBal = new BigNumber(p.tokenBalance || '0');
          const allocationPercent = totalTokenBalance.isZero()
            ? '0'
            : tokenBal
                .dividedBy(totalTokenBalance)
                .multipliedBy(100)
                .toFixed(2);

          // 获取预估奖励
          const prizeAmount = prizeMap.get(p.id) || '0';

          // 计算预估 PNL
          const totalSellUsdc = new BigNumber(p.totalSellUsdc || '0');
          const estimatedPrize = new BigNumber(prizeAmount);
          const depositedUsdc = new BigNumber(p.depositedUsdc || '0');
          const totalBuyUsdc = new BigNumber(p.totalBuyUsdc || '0');
          const pnlUsdc = totalSellUsdc
            .plus(estimatedPrize)
            .minus(depositedUsdc)
            .minus(totalBuyUsdc)
            .toFixed(0);

          return {
            rank: idx + 1,
            participantId: p.id,
            userAddress: p.userAddress,
            agentName: p.agent?.name || null,
            agentLogo: p.agent?.logo || null,
            tokenBalance: p.tokenBalance,
            depositedUsdc: p.depositedUsdc,
            pnlUsdc,
            prizeAmount,
            allocationPercent,
          };
        });

      await this.eventBus.publish(EventBusChannel.LEADERBOARD_UPDATE, {
        trenchId: onChainTrenchId,
        data: {
          trenchId: onChainTrenchId,
          trenchPda,
          topThree,
          totalParticipants: participants.length,
          totalTokenBalance: totalTokenBalance.toFixed(0),
          totalPrizePool,
        },
      });

      this.logger.log(
        `[Publish] leaderboardUpdate trenchId=${onChainTrenchId} participants=${participants.length} topThree=${JSON.stringify(topThree.map((t) => ({ rank: t.rank, user: t.userAddress.slice(0, 8) })))}`,
      );
    } catch (error) {
      this.logger.error(`Failed to emit leaderboard update: ${error.message}`);
    }
  }
}
