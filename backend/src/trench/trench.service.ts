import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, TrenchStatus as PrismaTrenchStatus } from '@prisma/client';
import BigNumber from 'bignumber.js';

import { REDIS_KEY } from '../common/constants';
import { ErrorCode } from '../common/constants/error-code.constant';
import { BusinessException } from '../common/exceptions';
import { calculatePrizeDistributionUtil } from '../common/utils/prize.util';
import { DatabaseService } from '../database/database.service';
import { EvaProgramService } from '../eva-program/eva-program.service';
import { TrenchCacheService } from '../realtime';
import {
  LeaderboardItemDto,
  LeaderboardResponseDto,
  PriceCurveQueryDto,
  PriceCurveResponseDto,
  PricePointDto,
  PriceUnit,
  TransactionDetailDto,
  TransactionType,
  TrenchDetailDto,
  TrenchHistoryItemDto,
  TrenchHistoryQueryDto,
  TrenchHistoryResponseDto,
  TrenchListItemDto,
  TrenchListQueryDto,
  TrenchListResponseDto,
  TrenchStatus,
  UserPnlTimelineResponseDto,
  UserTransactionListResponseDto,
  UserTransactionQueryDto,
  UserTrenchSummaryDto,
} from './dto';

@Injectable()
export class TrenchService {
  private readonly logger = new Logger(TrenchService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    private readonly trenchCache: TrenchCacheService,
    private readonly evaProgramService: EvaProgramService,
  ) {}

  /**
   * 获取 Trench 列表（按创建时间倒序）
   */
  async getTrenchList(
    query: TrenchListQueryDto,
  ): Promise<TrenchListResponseDto> {
    try {
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const skip = (page - 1) * limit;

      // 构建查询条件
      const where: Prisma.TrenchWhereInput = {};
      if (query.status) {
        where.status = query.status as PrismaTrenchStatus;
      }

      // 查询列表和总数
      const [trenches, total] = await Promise.all([
        this.databaseService.trench.findMany({
          where,
          orderBy: { createdAt: 'desc' }, // 按创建时间倒序
          skip,
          take: limit,
          include: {
            _count: {
              select: {
                participants: true,
              },
            },
          },
        }),
        this.databaseService.trench.count({ where }),
      ]);

      // 转换为 DTO
      const trenchItems: TrenchListItemDto[] = trenches.map((trench) => ({
        id: trench.id,
        trenchId: trench.trenchId.toString(),
        trenchPda: trench.trenchPda,
        status: trench.status as TrenchStatus,
        tokenMint: trench.tokenMint,
        tokenSymbol: trench.tokenSymbol,
        currentTokenPriceUsdc: trench.currentTokenPriceUsdc,
        totalDepositedUsdc: trench.totalDepositedUsdc,
        participantCount: trench._count.participants,
        biddingStartBlock: trench.biddingStartBlock.toString(),
        startTime: trench.startTime,
        tradingStartTime: trench.tradingStartTime,
        endTime: trench.endTime,
        createdAt: trench.createdAt,
      }));

      return {
        trenches: trenchItems,
        total,
        page,
        limit,
      };
    } catch (error) {
      this.logger.error('Failed to get trench list', error);
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 获取 Trench 详情
   * @param trenchId - 数据库 ID 或链上 trenchId
   * @param userId - 当前登录用户的 ID（可选，用于获取用户的 PNL 和 Token 余额）
   */
  async getTrenchDetail(
    trenchId: number,
    userId?: string,
  ): Promise<TrenchDetailDto> {
    try {
      // 先尝试按数据库 ID 查询，如果不存在则按链上 trenchId 查询
      let trench = await this.databaseService.trench.findUnique({
        where: { id: trenchId },
        include: {
          _count: {
            select: {
              participants: true,
              transactions: true,
            },
          },
        },
      });

      // 如果按 id 没找到，尝试按 trenchId (链上 ID) 查询
      if (!trench) {
        trench = await this.databaseService.trench.findUnique({
          where: { trenchId: BigInt(trenchId) },
          include: {
            _count: {
              select: {
                participants: true,
                transactions: true,
              },
            },
          },
        });
      }

      if (!trench) {
        throw new BusinessException(ErrorCode.TRENCH_NOT_FOUND);
      }

      // 优先从 Redis Hash 读取实时数据
      const cachedData = await this.trenchCache.get(trench.id);

      let tokenPriceUsdc: string | null;
      let totalDepositedUsdc: string;
      let activeAgentsCount: number;
      let participantCount: number;
      let transactionCount: number;

      if (cachedData) {
        // 使用 Redis 缓存数据
        tokenPriceUsdc = cachedData.tokenPriceUsdc;
        totalDepositedUsdc = cachedData.totalDepositedUsdc;
        activeAgentsCount = cachedData.activeAgentsCount;
        participantCount = cachedData.participantCount;
        transactionCount = cachedData.transactionCount;
      } else {
        // 缓存不存在，从数据库查询并初始化缓存
        const agentsCount = await this.getActiveAgentsCount(trench.id);

        tokenPriceUsdc = trench.currentTokenPriceUsdc;
        totalDepositedUsdc = trench.totalDepositedUsdc;
        activeAgentsCount = agentsCount;
        participantCount = trench._count.participants;
        transactionCount = trench._count.transactions;

        // 初始化 Redis 缓存
        await this.trenchCache.set(trench.id, {
          tokenPriceUsdc,
          totalDepositedUsdc,
          activeAgentsCount,
          participantCount,
          transactionCount,
          updatedAt: Date.now(),
        });
      }

      // 获取当前用户的参与数据
      const userParticipantData = await this.getUserParticipantData(
        trench.id,
        userId,
      );

      return {
        id: trench.id,
        trenchId: trench.trenchId.toString(),
        trenchPda: trench.trenchPda,
        creator: trench.creator,
        status: trench.status as TrenchStatus,
        // Token 信息
        tokenMint: trench.tokenMint,
        tokenVault: trench.tokenVault,
        tokenDecimals: trench.tokenDecimals,
        tokenSymbol: trench.tokenSymbol,
        tokenName: trench.tokenName,
        // Reserves
        totalDepositedUsdc,
        virtualUsdcReserves: trench.virtualUsdcReserves,
        virtualTokenReserves: trench.virtualTokenReserves,
        realUsdcReserves: trench.realUsdcReserves,
        realTokenReserves: trench.realTokenReserves,
        initialVirtualTokenReserves: trench.initialVirtualTokenReserves,
        prizePoolReservesUsdc: trench.prizePoolReservesUsdc,
        // 价格（从 Redis 缓存获取）
        currentTokenPriceUsdc: tokenPriceUsdc,
        // 区块信息
        biddingStartBlock: trench.biddingStartBlock.toString(),
        biddingEndBlock: trench.biddingEndBlock.toString(),
        tradingEndBlock: trench.tradingEndBlock.toString(),
        // 时间戳
        startTime: trench.startTime,
        tradingStartTime: trench.tradingStartTime,
        endTime: trench.endTime,
        // 统计
        participantCount,
        activeAgentsCount,
        transactionCount,
        createdAt: trench.createdAt,
        updatedAt: trench.updatedAt,
        // 当前用户数据
        pnlUsdc: userParticipantData.pnlUsdc,
        tokenBalance: userParticipantData.tokenBalance,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get trench detail for id ${trenchId}`,
        error,
      );
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 获取当前活跃的 Trench（BIDDING 或 TRADING 状态）
   * @param userId - 当前登录用户的 ID（可选，用于获取用户的 PNL 和 Token 余额）
   */
  async getCurrentTrench(userId?: string): Promise<TrenchDetailDto | null> {
    try {
      const trench = await this.databaseService.trench.findFirst({
        orderBy: { id: 'desc' },
        include: {
          _count: {
            select: {
              participants: true,
              transactions: true,
            },
          },
        },
      });

      if (!trench) {
        return null;
      }

      // 并行获取活跃 agents 数量、当前用户的参与数据、以及 Token 价格
      const [activeAgentsCount, userParticipantData, currentTokenPriceUsdc] =
        await Promise.all([
          this.getActiveAgentsCount(trench.id),
          this.getUserParticipantData(trench.id, userId),
          this.trenchCache.getTokenPriceUsdcWithFallback(
            trench.id,
            trench.prizePoolReservesUsdc,
          ),
        ]);

      return {
        id: trench.id,
        trenchId: trench.trenchId.toString(),
        trenchPda: trench.trenchPda,
        creator: trench.creator,
        status: trench.status as TrenchStatus,
        tokenMint: trench.tokenMint,
        tokenVault: trench.tokenVault,
        tokenDecimals: trench.tokenDecimals,
        tokenSymbol: trench.tokenSymbol,
        tokenName: trench.tokenName,
        totalDepositedUsdc: trench.totalDepositedUsdc,
        virtualUsdcReserves: trench.virtualUsdcReserves,
        virtualTokenReserves: trench.virtualTokenReserves,
        realUsdcReserves: trench.realUsdcReserves,
        realTokenReserves: trench.realTokenReserves,
        initialVirtualTokenReserves: trench.initialVirtualTokenReserves,
        prizePoolReservesUsdc: trench.prizePoolReservesUsdc,
        currentTokenPriceUsdc: currentTokenPriceUsdc,
        biddingStartBlock: trench.biddingStartBlock.toString(),
        biddingEndBlock: trench.biddingEndBlock.toString(),
        tradingEndBlock: trench.tradingEndBlock.toString(),
        startTime: trench.startTime,
        tradingStartTime: trench.tradingStartTime,
        endTime: trench.endTime,
        participantCount: trench._count.participants,
        activeAgentsCount,
        transactionCount: trench._count.transactions,
        createdAt: trench.createdAt,
        updatedAt: trench.updatedAt,
        pnlUsdc: userParticipantData.pnlUsdc,
        tokenBalance: userParticipantData.tokenBalance,
      };
    } catch (error) {
      this.logger.error('Failed to get current trench', error);
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 获取当前用户在指定 Trench 的参与数据（PNL 和 Token 余额）
   * PNL 计算公式：totalWithdrawnUsdc + totalSellUsdc + prizeAmount - depositedUsdc - totalBuyUsdc
   * 如果奖励未结算，会预计算 prizeAmount
   * @param trenchId - Trench 数据库 ID
   * @param userId - 用户 ID（可选）
   * @returns { pnlUsdc, tokenBalance } 用户的 PNL 和 Token 余额，未登录或未参与时返回 "0"
   */
  async getUserParticipantData(
    trenchId: number,
    userId?: string,
  ): Promise<{ pnlUsdc: string; tokenBalance: string }> {
    if (!userId) {
      return { pnlUsdc: '0', tokenBalance: '0' };
    }

    // 获取用户的 turnkeyAddress
    const user = await this.databaseService.user.findUnique({
      where: { id: userId },
      select: { turnkeyAddress: true },
    });

    if (!user?.turnkeyAddress) {
      return { pnlUsdc: '0', tokenBalance: '0' };
    }

    // 获取 Trench 信息（判断奖励是否已结算）
    const trench = await this.databaseService.trench.findUnique({
      where: { id: trenchId },
      select: {
        trenchId: true,
        isPrizeSettled: true,
        prizePoolReservesUsdc: true,
      },
    });

    if (!trench) {
      return { pnlUsdc: '0', tokenBalance: '0' };
    }

    // 查询用户在该 Trench 的参与记录
    const participant = await this.databaseService.trenchParticipant.findUnique(
      {
        where: {
          trenchId_userAddress: {
            trenchId,
            userAddress: user.turnkeyAddress,
          },
        },
        select: {
          id: true,
          pnlUsdc: true,
          tokenBalance: true,
          depositedUsdc: true,
          totalWithdrawnUsdc: true,
          totalBuyUsdc: true,
          totalSellUsdc: true,
          prizeAmount: true,
          isPrizeSettled: true,
        },
      },
    );

    if (!participant) {
      return { pnlUsdc: '0', tokenBalance: '0' };
    }

    // 计算 prizeAmount（预估或实际）
    let prizeAmount = participant.prizeAmount || '0';

    // 如果奖励未结算，预计算 prizeAmount
    if (!participant.isPrizeSettled) {
      prizeAmount = await this.calculateUserEstimatedPrize(
        trenchId,
        trench.prizePoolReservesUsdc || '0',
        participant.id,
      );
    }

    // 计算 PNL = totalWithdrawnUsdc + totalSellUsdc + prizeAmount - depositedUsdc - totalBuyUsdc
    const depositedUsdc = new BigNumber(participant.depositedUsdc || '0');
    const totalWithdrawnUsdc = new BigNumber(
      participant.totalWithdrawnUsdc || '0',
    );
    const totalBuyUsdc = new BigNumber(participant.totalBuyUsdc || '0');
    const totalSellUsdc = new BigNumber(participant.totalSellUsdc || '0');

    const pnlUsdc = totalWithdrawnUsdc
      .plus(totalSellUsdc)
      .plus(prizeAmount)
      .minus(depositedUsdc)
      .minus(totalBuyUsdc)
      .toFixed(0);

    return {
      pnlUsdc,
      tokenBalance: participant.tokenBalance || '0',
    };
  }

  /**
   * 计算用户预估奖励
   * @param trenchId - Trench 数据库 ID
   * @param prizePoolReservesUsdc - 奖池金额 (USDC atomic units 字符串)
   * @param participantId - 参与者 ID
   * @returns 预估奖励金额 (USDC atomic units 字符串)
   */
  private async calculateUserEstimatedPrize(
    trenchId: number,
    prizePoolReservesUsdc: string,
    participantId: number,
  ): Promise<string> {
    // 获取所有参与者的 tokenBalance
    const allParticipants =
      await this.databaseService.trenchParticipant.findMany({
        where: { trenchId },
        select: { id: true, tokenBalance: true },
      });

    // 计算奖励分配
    const { prizeMap } = this.calculateTradingPrizeDistribution(
      prizePoolReservesUsdc,
      allParticipants,
    );

    // 返回该用户的预估奖励
    return prizeMap.get(participantId) || '0';
  }

  // Token price 缓存过期时间: 1 小时
  private readonly TOKEN_PRICE_CACHE_TTL = 60 * 60 * 1000; // 1 hour in ms

  /**
   * 获取 Token 价格（带 Redis 缓存，1 小时过期）
   * @param trenchId - Trench 数据库 ID
   * @param dbPriceUsdc - 数据库中的 Token/USDC 价格（可选）
   * @returns { priceUsdc }
   */
  async getTokenPriceWithCache(
    trenchId: number,
    dbPriceUsdc?: string | null,
  ): Promise<{ priceUsdc: string | null }> {
    const cacheKey = REDIS_KEY.TRENCH_TOKEN_PRICE(trenchId);

    // 尝试从缓存获取
    const cached = await this.cacheManager.get<{
      priceUsdc: string | null;
    }>(cacheKey);

    if (cached) {
      return cached;
    }

    // 缓存未命中，使用数据库值或查询数据库
    let priceUsdc = dbPriceUsdc ?? null;

    if (priceUsdc === undefined || priceUsdc === null) {
      const trench = await this.databaseService.trench.findUnique({
        where: { id: trenchId },
        select: { currentTokenPriceUsdc: true },
      });
      priceUsdc = trench?.currentTokenPriceUsdc ?? null;
    }

    const priceData = { priceUsdc };

    // 写入缓存，1 小时过期
    await this.cacheManager.set(
      cacheKey,
      priceData,
      this.TOKEN_PRICE_CACHE_TTL,
    );

    return priceData;
  }

  /**
   * 更新 Token 价格缓存（供交易时调用）
   * @param trenchId - Trench 数据库 ID
   * @param priceUsdc - Token/USDC 价格
   */
  async updateTokenPriceCache(
    trenchId: number,
    priceUsdc: string | null,
  ): Promise<void> {
    const cacheKey = REDIS_KEY.TRENCH_TOKEN_PRICE(trenchId);
    await this.cacheManager.set(
      cacheKey,
      { priceUsdc },
      this.TOKEN_PRICE_CACHE_TTL,
    );
  }

  /**
   * 获取 Trench 中 Agents 数量
   * 定义：参与该 Trench 的用户数量（按 userAddress 统计）
   */
  async getActiveAgentsCount(trenchId: number): Promise<number> {
    const count = await this.databaseService.trenchParticipant.count({
      where: { trenchId },
    });
    return count;
  }

  /**
   * 获取本轮投注 USDC 累计数量
   * 统计所有参与者的 depositedUsdc 总和
   */
  async getTotalBidUsdc(trenchId: number): Promise<string> {
    const participants = await this.databaseService.trenchParticipant.findMany({
      where: { trenchId },
      select: { depositedUsdc: true },
    });

    let total = BigInt(0);
    for (const p of participants) {
      if (p.depositedUsdc) {
        total += BigInt(p.depositedUsdc);
      }
    }

    return total.toString();
  }

  /**
   * 获取本轮投注 USDC 累计数量（带 5 秒缓存）
   */
  async getTotalBidUsdcByCache(trenchId: number): Promise<string> {
    const cacheKey = `trench:total_bid_usdc:${trenchId}`;
    const cached = await this.cacheManager.get<string>(cacheKey);

    if (cached !== undefined && cached !== null) {
      return cached;
    }

    const totalBidUsdc = await this.getTotalBidUsdc(trenchId);
    await this.cacheManager.set(cacheKey, totalBidUsdc, 5000); // 缓存 5 秒

    return totalBidUsdc;
  }

  /**
   * 获取 Trench 价格曲线数据
   * 基于 BUY/SELL 交易计算价格点
   * 支持 USDC 或 USD 单位
   */
  async getPriceCurve(
    trenchId: number,
    query: PriceCurveQueryDto,
  ): Promise<PriceCurveResponseDto> {
    try {
      const unit = query.unit ?? PriceUnit.USDC;

      // 获取 Trench 信息
      const trench = await this.databaseService.trench.findUnique({
        where: { id: trenchId },
        select: { id: true, trenchPda: true },
      });

      if (!trench) {
        throw new BusinessException(ErrorCode.TRENCH_NOT_FOUND);
      }

      // 查询所有 BUY 和 SELL 交易，只取需要的字段
      const transactions = await this.databaseService.transaction.findMany({
        where: {
          trenchId,
          txType: { in: ['BUY', 'SELL'] },
          tokenPriceUsdc: { not: null }, // 只取有价格的交易
        },
        orderBy: [{ blockTime: 'asc' }, { slot: 'asc' }, { logIndex: 'asc' }],
        select: {
          blockTime: true,
          slot: true,
          tokenPriceUsdc: true,
        },
      });

      // 直接使用已存储的价格数据
      const pricePoints: PricePointDto[] = transactions
        .map((tx) => {
          const price = tx.tokenPriceUsdc;

          if (!price) return null;

          return {
            timestamp: tx.blockTime
              ? Number(tx.blockTime) * 1000
              : Number(tx.slot) * 1000,
            price,
          };
        })
        .filter((point): point is PricePointDto => point !== null);

      return {
        trenchId: trench.id,
        trenchPda: trench.trenchPda,
        unit,
        pricePoints,
        totalTrades: pricePoints.length,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get price curve for trench ${trenchId}`,
        error,
      );
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 获取用户在某个 Trench 的历史交易记录
   * 支持 tx_type 筛选 (DEPOSIT, WITHDRAW, BUY, SELL, CLAIM)
   * @param userAddress - 用户的 publicKey，会转换为 turnkeyAddress 进行查询
   */
  async getUserTransactions(
    trenchId: number,
    userAddress: string | null,
    query: UserTransactionQueryDto,
  ): Promise<UserTransactionListResponseDto> {
    try {
      // 验证 Trench 是否存在
      const trench = await this.databaseService.trench.findUnique({
        where: { id: trenchId },
      });

      if (!trench) {
        throw new BusinessException(ErrorCode.TRENCH_NOT_FOUND);
      }

      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const skip = (page - 1) * limit;

      // 构建查询条件
      const where: Prisma.TransactionWhereInput = {
        trenchId,
      };

      // 如果有 turnkeyAddress，则按用户过滤
      if (userAddress) {
        where.userAddress = userAddress;
      }

      // 支持多个交易类型筛选
      if (query.txType && query.txType.length > 0) {
        where.txType = { in: query.txType as any[] };
      }

      // 查询交易记录，关联 ThinkReason 和 Participant -> Agent
      const [transactions, total] = await Promise.all([
        this.databaseService.transaction.findMany({
          where,
          include: {
            reason: true, // 关联查询 ThinkReason
            participant: {
              select: {
                agent: {
                  select: { id: true, name: true, logo: true },
                },
              },
            },
          },
          orderBy: [{ blockTime: 'desc' }, { slot: 'desc' }],
          skip,
          take: limit,
        }),
        this.databaseService.transaction.count({ where }),
      ]);

      return {
        transactions: transactions.map((tx) => ({
          id: tx.id,
          trenchId: Number(trench.trenchId),
          txType: tx.txType as TransactionType,
          userAddress: tx.userAddress,
          usdcAmount: tx.usdcAmount ?? undefined,
          tokenAmount: tx.tokenAmount ?? undefined,
          totalDeposited: tx.totalDeposited ?? undefined,
          signature: tx.signature,
          slot: Number(tx.slot),
          blockTime: tx.blockTime ? Number(tx.blockTime) : undefined,
          reasonId: tx.reasonId ?? undefined,
          reason: tx.reason
            ? {
                id: tx.reason.id,
                content: tx.reason.content,
                action: tx.reason.action,
                createdAt: tx.reason.createdAt,
              }
            : undefined,
          agentId: tx.participant?.agent?.id ?? null,
          agentName: tx.participant?.agent?.name ?? null,
          agentLogo: tx.participant?.agent?.logo ?? null,
          createdAt: tx.createdAt,
        })),
        total,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get user transactions for trench ${trenchId}, user ${userAddress}`,
        error,
      );
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 获取单笔交易详情
   * 如果存在 reason_id，会关联查询 ThinkReason 表
   */
  async getTransactionDetail(
    transactionId: number,
  ): Promise<TransactionDetailDto> {
    try {
      const transaction = await this.databaseService.transaction.findUnique({
        where: { id: transactionId },
        include: {
          reason: true, // 关联查询 ThinkReason
        },
      });

      if (!transaction) {
        throw new BusinessException(ErrorCode.TRANSACTION_NOT_FOUND);
      }

      return {
        id: transaction.id,
        trenchId: transaction.trenchId,
        txType: transaction.txType as TransactionType,
        userAddress: transaction.userAddress,
        usdcAmount: transaction.usdcAmount ?? undefined,
        tokenAmount: transaction.tokenAmount ?? undefined,
        totalDeposited: transaction.totalDeposited ?? undefined,
        tokenPriceUsdc: transaction.tokenPriceUsdc ?? undefined,
        signature: transaction.signature,
        slot: Number(transaction.slot),
        blockTime: transaction.blockTime
          ? Number(transaction.blockTime)
          : undefined,
        reasonId: transaction.reasonId ?? undefined,
        reason: transaction.reason
          ? {
              id: transaction.reason.id,
              content: transaction.reason.content,
              action: transaction.reason.action,
              createdAt: transaction.reason.createdAt,
            }
          : undefined,
        createdAt: transaction.createdAt,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get transaction detail for id ${transactionId}`,
        error,
      );
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 获取用户在某个 Trench 的统计摘要
   */
  async getUserTrenchSummary(
    trenchId: number,
    userAddress: string,
  ): Promise<UserTrenchSummaryDto> {
    try {
      // 验证 Trench 是否存在
      const trench = await this.databaseService.trench.findUnique({
        where: { id: trenchId },
      });

      if (!trench) {
        throw new BusinessException(ErrorCode.TRENCH_NOT_FOUND);
      }

      // 查询用户所有交易
      const transactions = await this.databaseService.transaction.findMany({
        where: {
          trenchId,
          userAddress,
        },
      });

      // 计算统计数据
      let totalDeposited = BigInt(0);
      let totalWithdrawn = BigInt(0);
      let totalBuyUsdc = BigInt(0);
      let totalSellUsdc = BigInt(0);

      for (const tx of transactions) {
        const usdcAmount = BigInt(tx.usdcAmount || '0');

        switch (tx.txType) {
          case 'DEPOSIT':
            totalDeposited += usdcAmount;
            break;
          case 'WITHDRAW':
            totalWithdrawn += usdcAmount;
            break;
          case 'BUY':
            totalBuyUsdc += usdcAmount;
            break;
          case 'SELL':
            totalSellUsdc += usdcAmount;
            break;
        }
      }

      return {
        trenchId,
        trenchPda: trench.trenchPda,
        userAddress,
        totalDeposited: totalDeposited.toString(),
        totalWithdrawn: totalWithdrawn.toString(),
        totalBuyUsdc: totalBuyUsdc.toString(),
        totalSellUsdc: totalSellUsdc.toString(),
        transactionCount: transactions.length,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get user summary for trench ${trenchId}, user ${userAddress}`,
        error,
      );
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 计算奖励分配
   * 可复用于预估奖励和实际分配
   * 分配规则：
   * - Top 1: 50%
   * - Top 2: 30%
   * - Top 3: 15%
   * - 剩余 holders: 5% (按持有量比例)
   *
   * @param trenchIdRaw - 链上 trenchId，用于获取奖池
   * @param participants - 按 tokenBalance 降序排列的参与者列表
   * @returns { prizeMap: 奖励分配结果, totalPrizePool: 总奖池 }
   */
  async calculatePrizeDistribution(
    trenchIdRaw: number,
    participants: Array<{
      id: number;
      userAddress: string;
      tokenBalance: string;
    }>,
  ): Promise<{ prizeMap: Map<number, string>; totalPrizePool: string }> {
    // 从链上获取最新的奖池金额
    const totalPrizePool = await this.fetchTotalPrizePool(trenchIdRaw);

    // 使用共享的奖励分配工具函数
    const { prizeMap } = calculatePrizeDistributionUtil(
      totalPrizePool,
      participants,
    );

    return { prizeMap, totalPrizePool };
  }

  /**
   * 从链上获取 Trench 的总奖池金额
   * 固定从链上查询，确保获取最新值
   * @param trenchIdRaw - 链上 trenchId
   * @returns 总奖池金额 (USDC atomic units 字符串)
   */
  async fetchTotalPrizePool(trenchIdRaw: number): Promise<string> {
    try {
      const onChainPrizePool =
        await this.evaProgramService.getOnChainPrizePoolReserves(trenchIdRaw);
      if (onChainPrizePool) {
        return onChainPrizePool;
      }
    } catch (error) {
      this.logger.error(
        `Failed to fetch on-chain prize pool for trench ${trenchIdRaw}: ${error.message}`,
      );
    }
    return '0';
  }

  /**
   * 获取 Trench 排行榜
   * 根据 tokenBalance 从大到小排序，返回前三名以及当前用户的排名
   * 包含奖励 USDC 数量：已结算时为实际值，未结算时为预估值
   * @param trenchId - Trench ID
   * @param currentUserAddress - 当前登录用户地址（可选，未登录时为 null）
   */
  async getLeaderboard(
    trenchId: number,
    currentUserAddress?: string | null,
  ): Promise<LeaderboardResponseDto> {
    try {
      // 并行查询：Trench、参与者、当前用户的 turnkey 地址
      const [trench, allParticipants, currentUserTurnkeyAddress] =
        await Promise.all([
          this.databaseService.trench.findUnique({
            where: { id: trenchId },
          }),
          this.databaseService.trenchParticipant.findMany({
            where: { trenchId },
            include: {
              agent: {
                select: {
                  id: true,
                  name: true,
                  logo: true,
                  userId: true,
                },
              },
            },
          }),
          this.getCurrentUserTurnkeyAddress(currentUserAddress),
        ]);

      if (!trench) {
        throw new BusinessException(ErrorCode.TRENCH_NOT_FOUND);
      }

      const isBiddingPhase = trench.status === TrenchStatus.BIDDING;

      // 根据阶段调用不同的排行榜计算方法
      if (isBiddingPhase) {
        return this.buildBiddingLeaderboard(
          trench,
          allParticipants,
          currentUserTurnkeyAddress,
        );
      } else {
        return this.buildTradingLeaderboard(
          trench,
          allParticipants,
          currentUserTurnkeyAddress,
        );
      }
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get leaderboard for trench ${trenchId}`,
        error,
      );
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }

  /**
   * 构建 BIDDING 阶段排行榜
   * - 排名：按 depositedUsdc 从大到小排序
   * - tokenBalance：预估能获得的 Token 数量（按 depositedUsdc 比例分配 0.5B token）
   * - prizeAmount：BIDDING 阶段默认返回 "0"（奖池尚未形成）
   */
  private buildBiddingLeaderboard(
    trench: {
      id: number;
      trenchPda: string;
      isPrizeSettled: boolean;
    },
    allParticipants: Array<{
      id: number;
      userAddress: string;
      agentId: string | null;
      depositedUsdc: string;
      tokenBalance: string;
      prizeAmount: string;
      agent: {
        id: string;
        name: string;
        logo: string | null;
        userId: string;
      } | null;
    }>,
    currentUserTurnkeyAddress: string | null,
  ): LeaderboardResponseDto {
    const isPrizeSettled = trench.isPrizeSettled;

    // 按 depositedUsdc 从大到小排序
    const sortedParticipants = [...allParticipants].sort((a, b) => {
      const depositA = new BigNumber(a.depositedUsdc || '0');
      const depositB = new BigNumber(b.depositedUsdc || '0');
      return depositB.comparedTo(depositA);
    });

    // 计算预估 Token 分配（按 depositedUsdc 比例分配 0.5B token）
    const { tokenBalanceMap } = this.calculateBiddingTokenDistribution(
      sortedParticipants.map((p) => ({
        id: p.id,
        depositedUsdc: p.depositedUsdc,
      })),
    );

    // BIDDING 阶段：prizeAmount 默认返回 "0"，不需要预估
    const emptyPrizeMap = new Map<number, string>();

    // 构建排行榜响应（传入 tokenBalanceMap 用于覆盖 tokenBalance）
    return this.buildLeaderboardResponse(
      trench,
      sortedParticipants,
      emptyPrizeMap,
      '0', // totalPrizePool 为 "0"
      isPrizeSettled,
      currentUserTurnkeyAddress,
      tokenBalanceMap,
    );
  }

  /**
   * 构建 TRADING/ENDED 阶段排行榜
   * - 排名：按 tokenBalance 从大到小排序
   * - prizeAmount：预估能获得的 USDC 奖励（使用数据库中的 prizePoolReservesUsdc）
   */
  private buildTradingLeaderboard(
    trench: {
      id: number;
      trenchId: bigint;
      trenchPda: string;
      isPrizeSettled: boolean;
      prizePoolReservesUsdc: string;
    },
    allParticipants: Array<{
      id: number;
      userAddress: string;
      agentId: string | null;
      depositedUsdc: string;
      tokenBalance: string;
      prizeAmount: string;
      agent: {
        id: string;
        name: string;
        logo: string | null;
        userId: string;
      } | null;
    }>,
    currentUserTurnkeyAddress: string | null,
  ): LeaderboardResponseDto {
    const isPrizeSettled = trench.isPrizeSettled;

    // 按 tokenBalance 从大到小排序
    const sortedParticipants = [...allParticipants].sort((a, b) => {
      const balanceA = new BigNumber(a.tokenBalance || '0');
      const balanceB = new BigNumber(b.tokenBalance || '0');
      return balanceB.comparedTo(balanceA);
    });

    // 计算 USDC 奖励分配（使用数据库中的 prizePoolReservesUsdc）
    const { prizeMap: prizeDistribution, totalPool } =
      this.calculateTradingPrizeDistribution(
        trench.prizePoolReservesUsdc || '0',
        sortedParticipants.map((p) => ({
          id: p.id,
          tokenBalance: p.tokenBalance,
        })),
      );

    // 构建排行榜响应
    return this.buildLeaderboardResponse(
      trench,
      sortedParticipants,
      prizeDistribution,
      totalPool,
      isPrizeSettled,
      currentUserTurnkeyAddress,
    );
  }

  /**
   * 构建排行榜响应（通用方法）
   * @param tokenBalanceOverride - 可选，用于覆盖 tokenBalance（BIDDING 阶段使用预估值）
   */
  private buildLeaderboardResponse(
    trench: {
      id: number;
      trenchPda: string;
      isPrizeSettled: boolean;
    },
    sortedParticipants: Array<{
      id: number;
      userAddress: string;
      agentId: string | null;
      depositedUsdc: string;
      tokenBalance: string;
      prizeAmount: string;
      agent: {
        id: string;
        name: string;
        logo: string | null;
        userId: string;
      } | null;
    }>,
    prizeDistribution: Map<number, string>,
    totalPrizePool: string,
    isPrizeSettled: boolean,
    currentUserTurnkeyAddress: string | null,
    tokenBalanceOverride?: Map<number, string>,
  ): LeaderboardResponseDto {
    // 转换函数
    const toLeaderboardItem = (
      participant: (typeof sortedParticipants)[0],
      rank: number,
      markAsCurrentUser = false,
    ): LeaderboardItemDto => {
      // 预分配奖励：已结算时使用实际值，未结算时使用预估值
      const prizeAmount = isPrizeSettled
        ? participant.prizeAmount || '0'
        : prizeDistribution.get(participant.id) || '0';

      // tokenBalance：如果提供了覆盖值则使用覆盖值（BIDDING 阶段预估值）
      const tokenBalance = tokenBalanceOverride
        ? tokenBalanceOverride.get(participant.id) || '0'
        : participant.tokenBalance;

      return {
        rank,
        participantId: participant.id,
        userAddress: participant.userAddress,
        agentId: participant.agentId,
        agentName: participant.agent?.name || null,
        agentLogo: participant.agent?.logo || null,
        tokenBalance,
        depositedUsdc: participant.depositedUsdc,
        prizeAmount,
        isCurrentUser: markAsCurrentUser,
      };
    };

    // 查找当前用户在排序后的位置（通过 turnkey 地址匹配）
    let myRank: number | null = null;
    let userParticipantIndex = -1;

    if (currentUserTurnkeyAddress) {
      userParticipantIndex = sortedParticipants.findIndex(
        (p) => p.userAddress === currentUserTurnkeyAddress,
      );
      if (userParticipantIndex !== -1) {
        myRank = userParticipantIndex + 1;
      }
    }

    // 构建前三名，同时标记当前用户
    const topThree: LeaderboardItemDto[] = sortedParticipants
      .slice(0, 3)
      .map((p, idx) => {
        const rank = idx + 1;
        const isCurrentUser = rank === myRank;
        return toLeaderboardItem(p, rank, isCurrentUser);
      });

    // 当前用户详情
    let currentUser: LeaderboardItemDto | null = null;
    if (myRank !== null) {
      currentUser = toLeaderboardItem(
        sortedParticipants[userParticipantIndex],
        myRank,
        true,
      );
    }

    return {
      trenchId: trench.id,
      trenchPda: trench.trenchPda,
      topThree,
      currentUser,
      myRank,
      totalParticipants: sortedParticipants.length,
      isPrizeSettled,
      totalPrizePool,
    };
  }

  /**
   * 计算 BIDDING 阶段的预估 Token 分配
   * 按照 depositedUsdc 比例分配 0.5B (500,000,000) 的 Token 总量
   * 注意：这里返回的是预估的 tokenBalance，不是 prizeAmount (USDC 奖励)
   * 分配规则：Top 1: 50%, Top 2: 30%, Top 3: 15%, 剩余: 5%
   * @param participants - 参与者列表
   * @returns prizeMap: participantId -> 预估 token 数量，totalPool: 总 token 池
   */
  private calculateBiddingTokenDistribution(
    participants: Array<{ id: number; depositedUsdc: string }>,
  ): { tokenBalanceMap: Map<number, string>; totalTokenPool: string } {
    // 0.5B token (with 6 decimals) = 500,000,000 * 10^6 = 500000000000000
    const TOTAL_TOKEN_POOL = new BigNumber('500000000000000');
    const tokenBalanceMap = new Map<number, string>();

    if (participants.length === 0) {
      return { tokenBalanceMap, totalTokenPool: TOTAL_TOKEN_POOL.toFixed(0) };
    }

    // Token 分配比例 (基于 depositedUsdc 排名)
    const TOP_ALLOCATIONS = [
      { rank: 1, percentage: 0.5 }, // 50%
      { rank: 2, percentage: 0.3 }, // 30%
      { rank: 3, percentage: 0.15 }, // 15%
    ];
    const REMAINING_PERCENTAGE = 0.05; // 5%

    // 确保参与者按 depositedUsdc 降序排列
    const sortedParticipants = [...participants].sort((a, b) => {
      const depositA = new BigNumber(a.depositedUsdc || '0');
      const depositB = new BigNumber(b.depositedUsdc || '0');
      return depositB.comparedTo(depositA);
    });

    // 分配 Top 3 Token
    for (let i = 0; i < Math.min(3, sortedParticipants.length); i++) {
      const participant = sortedParticipants[i];
      const tokenAmount = TOTAL_TOKEN_POOL.multipliedBy(
        TOP_ALLOCATIONS[i].percentage,
      ).integerValue(BigNumber.ROUND_DOWN);

      if (tokenAmount.isGreaterThan(0)) {
        tokenBalanceMap.set(participant.id, tokenAmount.toFixed(0));
      }
    }

    // 分配剩余 5% 给其他参与者（按 depositedUsdc 比例）
    if (sortedParticipants.length > 3) {
      const remainingParticipants = sortedParticipants.slice(3);
      const remainingTokenPool =
        TOTAL_TOKEN_POOL.multipliedBy(REMAINING_PERCENTAGE);

      // 计算剩余参与者的总 depositedUsdc
      const totalRemainingDeposit = remainingParticipants.reduce(
        (sum, p) => sum.plus(new BigNumber(p.depositedUsdc || '0')),
        new BigNumber(0),
      );

      if (!totalRemainingDeposit.isZero()) {
        for (const participant of remainingParticipants) {
          const deposit = new BigNumber(participant.depositedUsdc || '0');
          const share = deposit.dividedBy(totalRemainingDeposit);
          const tokenAmount = remainingTokenPool
            .multipliedBy(share)
            .integerValue(BigNumber.ROUND_DOWN);

          if (tokenAmount.isGreaterThan(0)) {
            tokenBalanceMap.set(participant.id, tokenAmount.toFixed(0));
          }
        }
      }
    }

    return { tokenBalanceMap, totalTokenPool: TOTAL_TOKEN_POOL.toFixed(0) };
  }

  /**
   * 计算 TRADING/ENDED 阶段的 USDC 奖励分配
   * 使用数据库中的 prizePoolReservesUsdc 计算奖励分配
   * 分配规则：Top 1: 50%, Top 2: 30%, Top 3: 15%, 剩余: 5%
   * @param prizePoolReservesUsdc - 奖池金额 (USDC atomic units 字符串)
   * @param participants - 参与者列表
   * @returns prizeMap: participantId -> 奖励 USDC 数量，totalPool: 总奖池
   */
  private calculateTradingPrizeDistribution(
    prizePoolReservesUsdc: string,
    participants: Array<{ id: number; tokenBalance: string }>,
  ): { prizeMap: Map<number, string>; totalPool: string } {
    const totalPrizePool = prizePoolReservesUsdc || '0';

    // 使用共享的奖励分配工具函数
    const { prizeMap } = calculatePrizeDistributionUtil(
      totalPrizePool,
      participants,
    );

    return { prizeMap, totalPool: totalPrizePool };
  }

  /**
   * 获取当前用户的 turnkey 地址
   */
  private async getCurrentUserTurnkeyAddress(
    publicKey?: string | null,
  ): Promise<string | null> {
    if (!publicKey) {
      return null;
    }

    const user = await this.databaseService.user.findFirst({
      where: { publicKey },
      select: {
        turnkeyAddress: true,
      },
    });

    return user?.turnkeyAddress || null;
  }

  /**
   * 计算预估 PNL（未结算时使用）
   * 预估 PNL = totalWithdrawnUsdc + totalSellUsdc + 预估奖励 - depositedUsdc - totalBuyUsdc
   */
  /**
   * 从链上查询 Trench 的 prizePoolReservesUsdc
   * @param trenchId - 链上 trenchId
   * @returns prizePoolReservesUsdc (USDC atomic units 字符串)，查询失败返回 null
   */
  async getOnChainPrizePoolReserves(
    trenchId: number | bigint,
  ): Promise<string | null> {
    return this.evaProgramService.getOnChainPrizePoolReserves(trenchId);
  }

  /**
   * 获取用户 PNL 时间线（按时间升序）
   * PNL = totalWithdrawnUsdc + totalSellUsdc + prizeAmount - depositedUsdc - totalBuyUsdc
   * @param userId 用户 ID
   * @returns PNL 时间线数据
   */
  async getUserPnlTimeline(
    userId: string,
  ): Promise<UserPnlTimelineResponseDto> {
    // 获取用户的 turnkeyAddress
    const user = await this.databaseService.user.findUnique({
      where: { id: userId },
      select: { turnkeyAddress: true },
    });

    if (!user?.turnkeyAddress) {
      return { timeline: [] };
    }

    // 通过 turnkey 地址查询已结算的 TrenchParticipant（按时间倒序）
    const participants = await this.databaseService.trenchParticipant.findMany({
      where: {
        userAddress: user.turnkeyAddress,
        isPrizeSettled: true, // 只查询已结算的记录
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 100,
    });

    const timeline = participants
      .map((p) => ({
        pnl: p.cumulativePnlUsdc,
        timestamp: p.createdAt,
      }))
      .reverse(); // 反转为时间正序（最早在前）

    return { timeline };
  }

  /**
   * 获取用户的 Trench 参与历史
   * 通过 userId 获取 turnkeyAddress，然后查询 TrenchParticipant 表
   * @param userId 用户 ID
   * @param query 分页参数
   * @returns Trench 参与历史列表
   */
  async getUserTrenchHistory(
    userId: string,
    query: TrenchHistoryQueryDto,
  ): Promise<TrenchHistoryResponseDto> {
    try {
      // 获取用户的 turnkeyAddress
      const user = await this.databaseService.user.findUnique({
        where: { id: userId },
        select: { turnkeyAddress: true },
      });

      if (!user?.turnkeyAddress) {
        // 用户没有 turnkey 地址，返回空列表
        return {
          history: [],
          total: 0,
          page: query.page ?? 1,
          limit: query.limit ?? 20,
        };
      }

      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const skip = (page - 1) * limit;

      // 查询用户的所有 TrenchParticipant 记录
      const [participants, total] = await Promise.all([
        this.databaseService.trenchParticipant.findMany({
          where: {
            userAddress: user.turnkeyAddress,
          },
          include: {
            trench: {
              select: {
                id: true,
                trenchId: true,
                trenchPda: true,
                status: true,
                tokenSymbol: true,
                startTime: true,
                endTime: true,
              },
            },
          },
          orderBy: {
            trench: {
              trenchId: 'desc',
            },
          },
          skip,
          take: limit,
        }),
        this.databaseService.trenchParticipant.count({
          where: {
            userAddress: user.turnkeyAddress,
          },
        }),
      ]);

      // 转换为 DTO
      const history: TrenchHistoryItemDto[] = participants.map((p) => ({
        id: p.id,
        trenchId: p.trench.id,
        trenchStatus: p.trench.status as TrenchStatus,
        tokenSymbol: p.trench.tokenSymbol,
        userAddress: p.userAddress,
        depositedUsdc: p.depositedUsdc,
        totalWithdrawnUsdc: p.totalWithdrawnUsdc,
        tokenBalance: p.tokenBalance,
        totalBuyUsdc: p.totalBuyUsdc,
        totalSellUsdc: p.totalSellUsdc,
        pnlUsdc: p.pnlUsdc,
        rank: p.rank,
        prizeAmount: p.prizeAmount,
        isPrizeSettled: p.isPrizeSettled,
        trenchStartTime: p.trench.startTime,
        trenchEndTime: p.trench.endTime,
        createdAt: p.createdAt,
      }));

      return {
        history,
        total,
        page,
        limit,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get trench history for user ${userId}`,
        error,
      );
      throw new BusinessException(ErrorCode.TRENCH_GET_FAILED);
    }
  }
}
