import { BN } from '@coral-xyz/anchor';
import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, TransactionType, TrenchStatus } from '@prisma/client';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';
import BigNumber from 'bignumber.js';

import { DatabaseService } from '../database/database.service';
import { EvaProgramService } from '../eva-program/eva-program.service';
import { getProgramId } from '../eva-program/sdk';
import { PriceFeed, PriceService } from '../price/price.service';
import { TrenchCacheService } from '../realtime';
import { RedisService } from '../redis/redis.service';
import { EvaEventEmitterService } from './eva-event-emitter.service';
import {
  EvaEventType,
  EventHandlerContext,
  EVENTS,
  PriceData,
  PrismaTransactionClient,
  TransactionBatch,
} from './types';

// Agent ID 缓存配置
const AGENT_ID_CACHE_TTL_SECONDS = 24 * 60 * 60; // Redis TTL: 24 hours
const AGENT_ID_LOGIC_EXPIRY_SECONDS = 12 * 60 * 60; // Logic expiry: trigger async update when TTL <= 12 hours

/**
 * EVA Event Handlers Service
 * 负责处理各类链上事件并更新数据库
 */
@Injectable()
export class EvaEventHandlersService {
  private readonly logger = new Logger(EvaEventHandlersService.name);
  private readonly programId: PublicKey;

  constructor(
    private readonly prisma: DatabaseService,
    private readonly priceService: PriceService,
    @Inject(forwardRef(() => EvaProgramService))
    private readonly evaProgramService: EvaProgramService,
    private readonly eventEmitter: EvaEventEmitterService,
    private readonly trenchCache: TrenchCacheService,
    private readonly redisService: RedisService,
  ) {
    this.programId = getProgramId();
  }

  /**
   * Process parsed events and save to database
   */
  async processTransactionEvents(
    prisma: PrismaTransactionClient,
    tx: TransactionBatch,
    priceFeed?: PriceFeed,
  ) {
    const blockTime = tx.blockTime ? tx.blockTime : null;

    for (let logIndex = 0; logIndex < tx.events.length; logIndex++) {
      const event = tx.events[logIndex];

      try {
        if (EVENTS.has(event.name)) {
          const isNewEvent = await this.saveEventLog(
            prisma,
            event.name,
            event.data,
            tx.signature,
            tx.slot,
            blockTime,
            logIndex,
          );
          // 如果事件已存在，跳过处理
          if (!isNewEvent) {
            continue;
          }
        }

        const context: EventHandlerContext = {
          signature: tx.signature,
          slot: tx.slot,
          blockTime,
          logIndex,
          priceFeed,
        };

        switch (event.name) {
          case EvaEventType.CreateTrench:
            await this.handleCreateTrenchEvent(prisma, event.data, context);
            break;

          case EvaEventType.Deposit:
            await this.handleDepositEvent(prisma, event.data, context);
            break;

          case EvaEventType.Withdraw:
            await this.handleWithdrawEvent(prisma, event.data, context);
            break;

          case EvaEventType.Buy:
            await this.handleBuyEvent(prisma, event.data, context);
            break;

          case EvaEventType.Sell:
            await this.handleSellEvent(prisma, event.data, context);
            break;

          case EvaEventType.ClaimTokens:
            await this.handleClaimTokensEvent(prisma, event.data, context);
            break;

          case EvaEventType.Finalize:
            await this.handleFinalizeEvent(prisma, event.data, blockTime);
            break;

          case EvaEventType.ClosePool:
            await this.handleClosePoolEvent(prisma, event.data, blockTime);
            break;

          case EvaEventType.Initialize:
            await this.handleInitializeEvent(event.data);
            break;

          case EvaEventType.DistributePrize:
            await this.handleDistributePrizeEvent(prisma, event.data, context);
            break;

          default:
            this.logger.debug(`Unhandled event type: ${event.name}`);
        }
      } catch (error) {
        this.logger.error(
          `Failed to process event ${event.name} in tx ${tx.signature}: ${error.message}`,
        );
      }
    }
  }

  // ============== 事件处理方法 ==============

  /**
   * Handle CreateTrench event
   */
  private async handleCreateTrenchEvent(
    prisma: PrismaTransactionClient,
    data: any,
    ctx: EventHandlerContext,
  ) {
    const trenchPda = data.trench.toBase58();
    const trenchId = data.id.toNumber();
    const trenchPubkey = new PublicKey(trenchPda);

    // 计算 Token Mint PDA
    const [tokenMintPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('mint'), trenchPubkey.toBuffer()],
      this.programId,
    );
    const tokenMint = tokenMintPda.toBase58();

    // 计算 Token Vault (ATA)
    const tokenVaultPda = getAssociatedTokenAddressSync(
      tokenMintPda,
      trenchPubkey,
      true,
    );
    const tokenVault = tokenVaultPda.toBase58();

    const initialVirtualTokenReserves = data.initial_virtual_token_reserves
      ? data.initial_virtual_token_reserves.toString()
      : data.initialVirtualTokenReserves
        ? data.initialVirtualTokenReserves.toString()
        : '1000000000';

    const trenchData = {
      trenchId: BigInt(trenchId),
      trenchPda,
      creator: data.creator.toBase58(),
      tokenMint,
      tokenVault,
      tokenDecimals: 9,
      tokenSymbol: `EVA-${trenchId}`,
      tokenName: `EVA Arena Round ${trenchId}`,
      initialVirtualTokenReserves,
      virtualTokenReserves: initialVirtualTokenReserves,
      virtualUsdcReserves: '0',
      realUsdcReserves: '0',
      realTokenReserves: initialVirtualTokenReserves,
      biddingStartBlock: BigInt(ctx.slot),
      biddingEndBlock: BigInt(ctx.slot + 150),
      tradingEndBlock: BigInt(ctx.slot + 1350),
      startTime: ctx.blockTime ? new Date(ctx.blockTime * 1000) : new Date(),
    };

    const existing = await prisma.trench.findUnique({
      where: { trenchPda },
    });

    if (existing) {
      if (existing.trenchId === BigInt(0)) {
        await prisma.trench.update({
          where: { trenchPda },
          data: trenchData,
        });
        this.logger.log(
          `Updated placeholder trench ${trenchId} at slot ${ctx.slot}, tokenMint: ${tokenMint.slice(0, 8)}...`,
        );
      } else {
        this.logger.debug(
          `CreateTrenchEvent: Trench ${trenchId} already exists with real data`,
        );
      }
      return;
    }

    await prisma.trench.create({
      data: {
        ...trenchData,
        status: TrenchStatus.BIDDING,
      },
    });

    this.logger.log(
      `Created trench ${trenchId} at slot ${ctx.slot}, tokenMint: ${tokenMint.slice(0, 8)}...`,
    );

    // 推送新 Trench 创建事件，广播给所有客户端
    this.eventEmitter.emitTrenchUpdate(
      trenchId,
      trenchPda,
      {
        isNew: true,
        status: TrenchStatus.BIDDING,
        creator: data.creator.toBase58(),
        tokenMint,
        tokenSymbol: `EVA-${trenchId}`,
        tokenName: `EVA Arena Round ${trenchId}`,
        startTime: ctx.blockTime ? new Date(ctx.blockTime * 1000) : new Date(),
      },
      true, // broadcast to all clients
    );
  }

  /**
   * Handle Deposit event
   */
  private async handleDepositEvent(
    prisma: PrismaTransactionClient,
    data: any,
    ctx: EventHandlerContext,
  ) {
    const trenchPda = data.trench.toBase58();
    const userAddress = data.user.toBase58();
    const amount = data.amount.toString();
    const userDeposited = (
      data.user_deposited ?? data.userDeposited
    ).toString();
    const totalDeposited = (
      data.total_deposited ?? data.totalDeposited
    ).toString();

    this.logger.log('handleDepositEvent data:', { data, trenchPda });

    const trench = await this.getOrCreateTrenchByPda(
      prisma,
      trenchPda,
      ctx.slot,
    );
    if (!trench) return;

    const participant = await this.getOrCreateParticipant(
      prisma,
      trench.id,
      userAddress,
      trenchPda,
    );

    const reasonId = await this.extractReasonId(prisma, data);

    const createdTx = await prisma.transaction.create({
      data: {
        trenchId: trench.id,
        participantId: participant.id,
        txType: TransactionType.DEPOSIT,
        userAddress,
        usdcAmount: amount,
        totalDeposited,
        reasonId,
        signature: ctx.signature,
        slot: BigInt(ctx.slot),
        blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
        logIndex: ctx.logIndex,
      },
    });

    const trenchBalance = (
      data.trench_balance ?? data.trenchBalance
    )?.toString();

    await Promise.all([
      prisma.trenchParticipant.update({
        where: { id: participant.id },
        data: { depositedUsdc: userDeposited },
      }),
      prisma.trench.update({
        where: { id: trench.id },
        data: {
          totalDepositedUsdc: totalDeposited,
          ...(trenchBalance && { prizePoolReserves: trenchBalance }),
        },
      }),
    ]);

    // Increment agent transactionCount for leaderboard
    await this.incrementAgentTransactionCount(prisma, userAddress);

    this.logger.debug(
      `Deposit: ${amount} USDC from ${userAddress.slice(0, 8)}...`,
    );

    const onChainTrenchId = Number(trench.trenchId);
    this.eventEmitter.emitTransactionEvent(onChainTrenchId, {
      id: createdTx.id,
      txType: TransactionType.DEPOSIT,
      userAddress,
      usdcAmount: amount,
      tokenAmount: null,
      totalDeposited,
      tokenPriceUsdc: null,
      signature: ctx.signature,
      slot: BigInt(ctx.slot),
      blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
      createdAt: createdTx.createdAt,
    });
    this.eventEmitter.emitTrenchUpdate(onChainTrenchId, trenchPda, {
      totalDepositedUsdc: totalDeposited,
      prizePoolReserves: trenchBalance,
    });
  }

  /**
   * Handle Withdraw event
   */
  private async handleWithdrawEvent(
    prisma: PrismaTransactionClient,
    data: any,
    ctx: EventHandlerContext,
  ) {
    const trenchPda = data.trench.toBase58();
    const userAddress = data.user.toBase58();
    const amount = data.amount.toString();
    const userDeposited = (
      data.user_deposited ?? data.userDeposited
    ).toString();
    const totalDeposited = (
      data.total_deposited ?? data.totalDeposited
    ).toString();

    this.logger.log('handleWithdrawEvent data:', { data, trenchPda });

    const trench = await this.getOrCreateTrenchByPda(
      prisma,
      trenchPda,
      ctx.slot,
    );
    if (!trench) return;

    const participant = await this.getOrCreateParticipant(
      prisma,
      trench.id,
      userAddress,
      trenchPda,
    );

    const reasonId = await this.extractReasonId(prisma, data);

    const createdTx = await prisma.transaction.create({
      data: {
        trenchId: trench.id,
        participantId: participant.id,
        txType: TransactionType.WITHDRAW,
        userAddress,
        usdcAmount: amount,
        totalDeposited,
        reasonId,
        signature: ctx.signature,
        slot: BigInt(ctx.slot),
        blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
        logIndex: ctx.logIndex,
      },
    });

    const trenchBalance = (
      data.trench_balance ?? data.trenchBalance
    )?.toString();

    await Promise.all([
      prisma.trenchParticipant.update({
        where: { id: participant.id },
        data: { depositedUsdc: userDeposited },
      }),
      prisma.trench.update({
        where: { id: trench.id },
        data: {
          totalDepositedUsdc: totalDeposited,
          ...(trenchBalance && { prizePoolReserves: trenchBalance }),
        },
      }),
    ]);

    // Increment agent transactionCount for leaderboard
    await this.incrementAgentTransactionCount(prisma, userAddress);

    this.logger.debug(
      `Withdraw: ${amount} USDC from ${userAddress.slice(0, 8)}...`,
    );

    const onChainTrenchId = Number(trench.trenchId);
    this.eventEmitter.emitTransactionEvent(onChainTrenchId, {
      id: createdTx.id,
      txType: TransactionType.WITHDRAW,
      userAddress,
      usdcAmount: amount,
      tokenAmount: null,
      totalDeposited,
      tokenPriceUsdc: null,
      signature: ctx.signature,
      slot: BigInt(ctx.slot),
      blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
      createdAt: createdTx.createdAt,
    });
    this.eventEmitter.emitTrenchUpdate(onChainTrenchId, trenchPda, {
      totalDepositedUsdc: totalDeposited,
      prizePoolReserves: trenchBalance,
    });
  }

  /**
   * Handle Buy event
   */
  private async handleBuyEvent(
    prisma: PrismaTransactionClient,
    data: any,
    ctx: EventHandlerContext,
  ) {
    const trenchPda = data.trench.toBase58();
    const userAddress = data.user.toBase58();
    const usdcAmount = (data.usdc_amount ?? data.usdcAmount).toString();
    const tokenAmount = (data.token_amount ?? data.tokenAmount).toString();

    // 提取交易前的储备量（用于更准确的价格计算）
    const preVirtualUsdcReserves = (
      data.pre_virtual_usdc_reserves ?? data.preVirtualUsdcReserves
    )?.toString();
    const preVirtualTokenReserves = (
      data.pre_virtual_token_reserves ?? data.preVirtualTokenReserves
    )?.toString();

    this.logger.log('handleBuyEvent data:', { data, trenchPda });

    const trench = await this.getOrCreateTrenchByPda(
      prisma,
      trenchPda,
      ctx.slot,
    );
    if (!trench) return;

    const participant = await this.getOrCreateParticipant(
      prisma,
      trench.id,
      userAddress,
      trenchPda,
    );

    const reasonId = await this.extractReasonId(prisma, data);

    // 使用储备量计算价格（如果可用）
    const reserves =
      preVirtualUsdcReserves && preVirtualTokenReserves
        ? {
            virtualUsdcReserves: preVirtualUsdcReserves,
            virtualTokenReserves: preVirtualTokenReserves,
          }
        : undefined;

    const priceData = await this.calculatePriceData(
      usdcAmount,
      tokenAmount,
      ctx.priceFeed,
      reserves,
    );

    const createdTx = await prisma.transaction.create({
      data: {
        trenchId: trench.id,
        participantId: participant.id,
        txType: TransactionType.BUY,
        userAddress,
        usdcAmount,
        tokenAmount,
        tokenPriceUsdc: priceData.tokenPriceUsdc,
        reasonId,
        signature: ctx.signature,
        slot: BigInt(ctx.slot),
        blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
        logIndex: ctx.logIndex,
      },
    });

    const currentBuyUsdc = new BN(participant.totalBuyUsdc || '0');
    const currentBuyToken = new BN(participant.totalBuyToken || '0');
    const currentTokenBalance = new BN(participant.tokenBalance || '0');
    const newTokenBalance = currentTokenBalance.add(new BN(tokenAmount));

    const trenchBalance = (
      data.trench_balance ?? data.trenchBalance
    )?.toString();

    await Promise.all([
      prisma.trenchParticipant.update({
        where: { id: participant.id },
        data: {
          totalBuyUsdc: currentBuyUsdc.add(new BN(usdcAmount)).toString(),
          totalBuyToken: currentBuyToken.add(new BN(tokenAmount)).toString(),
          tokenBalance: newTokenBalance.toString(),
        },
      }),
      ...(trenchBalance
        ? [
            prisma.trench.update({
              where: { id: trench.id },
              data: { prizePoolReservesUsdc: trenchBalance },
            }),
          ]
        : []),
    ]);

    // Increment agent transactionCount for leaderboard
    await this.incrementAgentTransactionCount(prisma, userAddress);

    this.logger.debug(
      `Buy: ${usdcAmount} USDC -> ${tokenAmount} tokens by ${userAddress}`,
    );

    const onChainTrenchId = Number(trench.trenchId);
    this.eventEmitter.emitTransactionEvent(onChainTrenchId, {
      id: createdTx.id,
      txType: TransactionType.BUY,
      userAddress,
      usdcAmount,
      tokenAmount,
      totalDeposited: null,
      tokenPriceUsdc: priceData.tokenPriceUsdc,
      signature: ctx.signature,
      slot: BigInt(ctx.slot),
      blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
      createdAt: createdTx.createdAt,
    });
    this.eventEmitter.emitPriceUpdate(
      onChainTrenchId,
      trenchPda,
      priceData.tokenPriceUsdc,
      ctx.blockTime,
    );
    this.eventEmitter.emitTrenchUpdate(onChainTrenchId, trenchPda, {
      tokenPriceUsdc: priceData.tokenPriceUsdc,
      prizePoolReserves: trenchBalance,
    });
    this.eventEmitter.emitLeaderboardUpdate(
      onChainTrenchId,
      trenchPda,
      trench.id,
    );

    // 缓存 Token 价格到 Redis (1 hour TTL)
    if (priceData.tokenPriceUsdc) {
      this.trenchCache.setTokenPriceUsdc(trench.id, priceData.tokenPriceUsdc);
    }
  }

  /**
   * Handle Sell event
   */
  private async handleSellEvent(
    prisma: PrismaTransactionClient,
    data: any,
    ctx: EventHandlerContext,
  ) {
    const trenchPda = data.trench.toBase58();
    const userAddress = data.user.toBase58();
    const usdcAmount = (data.usdc_amount ?? data.usdcAmount).toString();
    const tokenAmount = (data.token_amount ?? data.tokenAmount).toString();

    // 提取交易前的储备量（用于更准确的价格计算）
    const preVirtualUsdcReserves = (
      data.pre_virtual_usdc_reserves ?? data.preVirtualUsdcReserves
    )?.toString();
    const preVirtualTokenReserves = (
      data.pre_virtual_token_reserves ?? data.preVirtualTokenReserves
    )?.toString();

    this.logger.log('handleSellEvent data:', { data, trenchPda });

    const trench = await this.getOrCreateTrenchByPda(
      prisma,
      trenchPda,
      ctx.slot,
    );
    if (!trench) return;

    const participant = await this.getOrCreateParticipant(
      prisma,
      trench.id,
      userAddress,
      trenchPda,
    );

    const reasonId = await this.extractReasonId(prisma, data);

    // 使用储备量计算价格（如果可用）
    const reserves =
      preVirtualUsdcReserves && preVirtualTokenReserves
        ? {
            virtualUsdcReserves: preVirtualUsdcReserves,
            virtualTokenReserves: preVirtualTokenReserves,
          }
        : undefined;

    const priceData = await this.calculatePriceData(
      usdcAmount,
      tokenAmount,
      ctx.priceFeed,
      reserves,
    );

    const createdTx = await prisma.transaction.create({
      data: {
        trenchId: trench.id,
        participantId: participant.id,
        txType: TransactionType.SELL,
        userAddress,
        usdcAmount,
        tokenAmount,
        tokenPriceUsdc: priceData.tokenPriceUsdc,
        reasonId,
        signature: ctx.signature,
        slot: BigInt(ctx.slot),
        blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
        logIndex: ctx.logIndex,
      },
    });

    const currentSellUsdc = new BN(participant.totalSellUsdc || '0');
    const currentSellToken = new BN(participant.totalSellToken || '0');
    const currentTokenBalance = new BN(participant.tokenBalance || '0');
    const subtracted = currentTokenBalance.sub(new BN(tokenAmount));
    const newTokenBalance = subtracted.isNeg() ? new BN(0) : subtracted;

    const trenchBalance = (
      data.trench_balance ?? data.trenchBalance
    )?.toString();

    await Promise.all([
      prisma.trenchParticipant.update({
        where: { id: participant.id },
        data: {
          totalSellUsdc: currentSellUsdc.add(new BN(usdcAmount)).toString(),
          totalSellToken: currentSellToken.add(new BN(tokenAmount)).toString(),
          tokenBalance: newTokenBalance.toString(),
        },
      }),
      ...(trenchBalance
        ? [
            prisma.trench.update({
              where: { id: trench.id },
              data: { prizePoolReservesUsdc: trenchBalance },
            }),
          ]
        : []),
    ]);

    // Increment agent transactionCount for leaderboard
    await this.incrementAgentTransactionCount(prisma, userAddress);

    this.logger.debug(
      `Sell: ${tokenAmount} tokens -> ${usdcAmount} USDC by ${userAddress}`,
    );

    const onChainTrenchId = Number(trench.trenchId);
    this.eventEmitter.emitTransactionEvent(onChainTrenchId, {
      id: createdTx.id,
      txType: TransactionType.SELL,
      userAddress,
      usdcAmount,
      tokenAmount,
      totalDeposited: null,
      tokenPriceUsdc: priceData.tokenPriceUsdc,
      signature: ctx.signature,
      slot: BigInt(ctx.slot),
      blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
      createdAt: createdTx.createdAt,
    });
    this.eventEmitter.emitPriceUpdate(
      onChainTrenchId,
      trenchPda,
      priceData.tokenPriceUsdc,
      ctx.blockTime,
    );
    this.eventEmitter.emitTrenchUpdate(onChainTrenchId, trenchPda, {
      tokenPriceUsdc: priceData.tokenPriceUsdc,
      prizePoolReserves: trenchBalance,
    });
    this.eventEmitter.emitLeaderboardUpdate(
      onChainTrenchId,
      trenchPda,
      trench.id,
    );

    // 缓存 Token 价格到 Redis (1 hour TTL)
    if (priceData.tokenPriceUsdc) {
      this.trenchCache.setTokenPriceUsdc(trench.id, priceData.tokenPriceUsdc);
    }
  }

  /**
   * Handle ClaimTokens event
   */
  private async handleClaimTokensEvent(
    prisma: PrismaTransactionClient,
    data: any,
    ctx: EventHandlerContext,
  ) {
    const trenchPda = data.trench.toBase58();
    const userAddress = data.user.toBase58();
    const amount = data.amount.toString();

    const trench = await this.getOrCreateTrenchByPda(
      prisma,
      trenchPda,
      ctx.slot,
    );
    if (!trench) return;

    const participant = await this.getOrCreateParticipant(
      prisma,
      trench.id,
      userAddress,
      trenchPda,
    );

    await prisma.transaction.create({
      data: {
        trenchId: trench.id,
        participantId: participant.id,
        txType: TransactionType.CLAIM,
        userAddress,
        tokenAmount: amount,
        signature: ctx.signature,
        slot: BigInt(ctx.slot),
        blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
        logIndex: ctx.logIndex,
      },
    });

    const newTokenBalance = (
      BigInt(participant.tokenBalance || '0') + BigInt(amount)
    ).toString();

    await prisma.trenchParticipant.update({
      where: { id: participant.id },
      data: {
        isClaimed: true,
        tokenBalance: newTokenBalance,
      },
    });

    this.logger.debug(
      `Claim: ${amount} tokens by ${userAddress}, new balance: ${newTokenBalance}`,
    );
  }

  /**
   * Handle Finalize event
   */
  private async handleFinalizeEvent(
    prisma: PrismaTransactionClient,
    data: any,
    blockTime?: number | null,
  ) {
    const trenchPda = data.trench.toBase58();
    const solForLp = data.sol_for_lp?.toString() || '0';
    const tokensForLp = data.tokens_for_lp?.toString() || '0';

    this.logger.log('FinalizeEvent: handleFinalizeEvent data:', {
      trenchPda,
      solForLp,
      tokensForLp,
    });

    await prisma.trench.updateMany({
      where: { trenchPda },
      data: {
        status: TrenchStatus.TRADING,
        tradingStartTime: blockTime ? new Date(blockTime * 1000) : new Date(),
        realUsdcReserves: solForLp,
        realTokenReserves: tokensForLp,
      },
    });

    this.logger.log(
      `Trench ${trenchPda} finalized: realUsdcReserves=${solForLp}, realTokenReserves=${tokensForLp}`,
    );

    const trench = await prisma.trench.findUnique({
      where: { trenchPda },
      select: { id: true, trenchId: true },
    });

    if (trench && trench.trenchId) {
      const onChainTrenchId = Number(trench.trenchId);
      this.logger.log(
        `Triggering batchClaimTokens for Trench ${onChainTrenchId} after FinalizeEvent`,
      );
      this.evaProgramService
        .batchClaimTokens(onChainTrenchId)
        .catch((error) => {
          this.logger.error(
            `Failed to batch claim tokens for Trench ${onChainTrenchId}: ${error.message}`,
          );
        });
      this.eventEmitter.emitTrenchUpdate(onChainTrenchId, trenchPda, {
        status: TrenchStatus.TRADING,
        realUsdcReserves: solForLp,
      });
    }
  }

  /**
   * Handle ClosePool event
   * 更新状态为 ENDED，计算并更新参与者排名
   * 触发 settlePrizes 进行链上奖励分发，分发完成后会发出 DistributePrizeEvent
   */
  private async handleClosePoolEvent(
    prisma: PrismaTransactionClient,
    data: any,
    blockTime?: number | null,
  ) {
    const trenchPda = data.trench.toBase58();

    await prisma.trench.updateMany({
      where: { trenchPda },
      data: {
        status: TrenchStatus.ENDED,
        endTime: blockTime ? new Date(blockTime * 1000) : new Date(),
      },
    });

    this.logger.log(`Trench ${trenchPda} pool closed (Ended)`);

    const trench = await prisma.trench.findUnique({
      where: { trenchPda },
      select: { id: true, trenchId: true },
    });

    if (trench && trench.trenchId) {
      const onChainTrenchId = Number(trench.trenchId);

      // 计算并更新参与者排名
      await this.calculateAndUpdateParticipantsRank(prisma, trench.id);

      this.logger.log(
        `Triggering settlePrizes for Trench ${onChainTrenchId} after ClosePoolEvent`,
      );

      // 异步执行链上奖励分发，不阻塞事件处理
      // 分发完成后链上会发出 DistributePrizeEvent，由 handleDistributePrizeEvent 处理
      this.evaProgramService.settlePrizes(onChainTrenchId).catch((error) => {
        this.logger.error(
          `Failed to settle prizes for Trench ${onChainTrenchId}: ${error.message}`,
        );
      });

      this.eventEmitter.emitTrenchUpdate(onChainTrenchId, trenchPda, {
        status: TrenchStatus.ENDED,
      });
    }
  }

  /**
   * Handle Initialize event
   */
  private async handleInitializeEvent(data: any) {
    const admin = data.admin.toBase58();
    this.logger.log(`Program initialized by admin: ${admin}`);
  }

  /**
   * Handle DistributePrize event
   * 根据链上事件中的 winners 和 amounts 数据创建 PRIZE 交易记录
   * 更新 Trench 状态并计算参与者 PNL
   */
  private async handleDistributePrizeEvent(
    prisma: PrismaTransactionClient,
    data: any,
    ctx: EventHandlerContext,
  ) {
    const trenchPda = data.trench.toBase58();
    const winners: PublicKey[] = data.winners || [];
    const amounts: BN[] = data.amounts || [];
    const totalWinners = data.total_winners?.toNumber?.() || winners.length;
    const timestamp = data.timestamp?.toNumber?.() || null;

    this.logger.log(
      `DistributePrizeEvent: trench=${trenchPda}, winners=${totalWinners}`,
    );

    // 获取 Trench 信息
    const trench = await prisma.trench.findUnique({
      where: { trenchPda },
      select: { id: true, trenchId: true },
    });

    if (!trench) {
      this.logger.warn(`Trench not found for PDA: ${trenchPda}`);
      return;
    }

    // 为每个获奖者创建 PRIZE 交易记录
    for (let i = 0; i < winners.length; i++) {
      const winnerAddress = winners[i].toBase58();
      const prizeAmount = amounts[i].toString();

      // 跳过奖励金额为 0 的记录
      if (prizeAmount === '0') continue;

      // 查找或创建参与者
      const participant = await this.getOrCreateParticipant(
        prisma,
        trench.id,
        winnerAddress,
        trenchPda,
      );

      // 检查是否已存在该奖励交易（使用 participantId + userAddress + 原始 signature 联合查询）
      const existingPrizeTx = await prisma.transaction.findFirst({
        where: {
          participantId: participant.id,
          userAddress: winnerAddress,
          signature: { startsWith: ctx.signature },
          txType: TransactionType.PRIZE,
        },
      });
      if (existingPrizeTx) {
        this.logger.warn(
          `PRIZE transaction already exists for ${winnerAddress}, skipping, participantId: ${participant.id}`,
        );
        continue;
      }

      // 创建 PRIZE 交易记录
      await prisma.transaction.create({
        data: {
          trenchId: trench.id,
          participantId: participant.id,
          txType: TransactionType.PRIZE,
          userAddress: winnerAddress,
          usdcAmount: prizeAmount,
          tokenAmount: '0',
          signature: ctx.signature,
          slot: BigInt(ctx.slot),
          blockTime: ctx.blockTime ? BigInt(ctx.blockTime) : null,
          logIndex: ctx.logIndex + i,
        },
      });

      // 更新参与者的奖励金额
      await prisma.trenchParticipant.update({
        where: { id: participant.id },
        data: { prizeAmount, isPrizeSettled: true },
      });
    }

    // 更新 Trench 状态，标记奖励已结算
    await prisma.trench.updateMany({
      where: { trenchPda },
      data: {
        isPrizeSettled: true,
        settledAt: timestamp ? new Date(timestamp * 1000) : new Date(),
      },
    });

    // 计算并更新所有参与者的 PNL
    await this.calculateAndUpdateParticipantsPnl(prisma, trench.id);

    this.logger.log(
      `Prize distributed for trench ${trenchPda}, ${winners.length} winners, PNL calculated`,
    );

    // 推送更新
    const onChainTrenchId = Number(trench.trenchId);
    this.eventEmitter.emitTrenchUpdate(onChainTrenchId, trenchPda, {
      status: TrenchStatus.ENDED,
    });
  }

  // ============== 辅助方法 ==============

  /**
   * 从事件数据中提取并验证 reasonId
   * @param prisma Prisma 事务客户端
   * @param data 事件数据
   * @returns reasonId 或 null
   */
  private async extractReasonId(
    prisma: PrismaTransactionClient,
    data: any,
  ): Promise<number | null> {
    const thinkId = data.think_id ?? data.thinkId;
    let reasonId: number | null =
      thinkId && thinkId.toString() !== '0' ? Number(thinkId.toString()) : null;

    if (reasonId) {
      const reasonExists = await prisma.thinkReason.findUnique({
        where: { id: reasonId },
      });
      if (!reasonExists) {
        this.logger.warn(
          `ThinkReason with id ${reasonId} not found, setting reasonId to null`,
        );
        reasonId = null;
      }
    }

    return reasonId;
  }

  /**
   * 保存事件到 EventLog 表
   */
  private async saveEventLog(
    prisma: PrismaTransactionClient,
    eventType: string,
    eventData: any,
    txHash: string,
    slot: number,
    blockTime: number | null,
    logIndex: number,
  ): Promise<boolean> {
    try {
      let trenchId: bigint;

      if (eventType === EvaEventType.CreateTrench) {
        trenchId = BigInt(eventData.id.toNumber());
      } else {
        const trenchPda = eventData.trench?.toBase58?.();
        if (!trenchPda) {
          this.logger.warn(
            `Cannot extract trenchPda from event ${eventType}, skipping EventLog`,
          );
          return true;
        }

        const trench = await prisma.trench.findUnique({
          where: { trenchPda },
          select: { trenchId: true },
        });

        if (!trench) {
          this.logger.warn(
            `Trench not found for pda ${trenchPda}, skipping EventLog for ${eventType}`,
          );
          return true;
        }
        trenchId = trench.trenchId;
      }

      const existingEvent = await prisma.eventLog.findUnique({
        where: {
          eventType_trenchId_txHash_logIndex: {
            eventType,
            trenchId,
            txHash,
            logIndex,
          },
        },
      });

      if (existingEvent) {
        this.logger.debug(
          `EventLog already exists: ${eventType} for trench ${trenchId} in tx ${txHash} at logIndex ${logIndex}, skipping`,
        );
        return false;
      }

      const serializedEventData = this.serializeEventData(eventData);

      await prisma.eventLog.create({
        data: {
          eventType,
          eventData: serializedEventData,
          trenchId,
          txHash,
          logIndex,
          slot: BigInt(slot),
          blockTime: blockTime ? BigInt(blockTime) : null,
        },
      });

      this.logger.debug(
        `Saved EventLog: ${eventType} for trench ${trenchId} in tx ${txHash.slice(0, 8)}... at logIndex ${logIndex}`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to save EventLog for ${eventType}: ${error.message}`,
      );
      return true;
    }
  }

  /**
   * 序列化事件数据
   */
  private serializeEventData(data: any): Record<string, any> {
    const result: Record<string, any> = {};

    for (const [key, value] of Object.entries(data)) {
      if (value === null || value === undefined) {
        result[key] = null;
      } else if (typeof value === 'bigint') {
        result[key] = value.toString();
      } else if (value instanceof BN) {
        result[key] = value.toString();
      } else if (value instanceof PublicKey) {
        result[key] = value.toBase58();
      } else if (
        typeof (value as { toBase58?: () => string })?.toBase58 === 'function'
      ) {
        result[key] = (value as { toBase58: () => string }).toBase58();
      } else if (
        typeof (value as { toNumber?: () => number })?.toNumber === 'function'
      ) {
        result[key] = (value as { toNumber: () => number }).toNumber();
      } else if (
        typeof (value as { toString?: () => string })?.toString ===
          'function' &&
        typeof value !== 'string'
      ) {
        result[key] = String(value);
      } else {
        result[key] = value;
      }
    }

    return result;
  }

  /**
   * 计算 Token 价格 (USDC)
   *
   * @param usdcAmountAtomic USDC 数量 (atomic units, 6 decimals)
   * @param tokenAmountRaw Token 数量 (最小单位，6 decimals)
   * @param priceFeed 价格源 (unused for USDC, kept for interface compatibility)
   * @param reserves 可选的储备量数据，用于更准确的价格计算
   */
  async calculatePriceData(
    usdcAmountAtomic: string,
    tokenAmountRaw: string | null,
    priceFeed?: PriceFeed,
    reserves?: {
      virtualUsdcReserves: string;
      virtualTokenReserves: string;
    },
  ): Promise<PriceData> {
    try {
      // USDC 是稳定币，1 USDC = $1 USD
      const USDC_DECIMALS = 1e6;

      // 将 USDC atomic units 转换为 USDC
      const usdcAmountBN = new BigNumber(usdcAmountAtomic).dividedBy(
        USDC_DECIMALS,
      );

      let tokenPriceUsdc: string | null = null;

      // 优先使用储备量计算价格（更准确）
      // price = virtualUsdcReserves / virtualTokenReserves
      // USDC: 6 decimals, Token: 6 decimals，无需精度调整
      if (reserves) {
        const virtualUsdc = new BigNumber(reserves.virtualUsdcReserves);
        const virtualToken = new BigNumber(reserves.virtualTokenReserves);

        if (!virtualToken.isZero() && !virtualUsdc.isZero()) {
          // USDC 和 Token 都是 6 位精度，直接计算
          const rawPrice = virtualUsdc.dividedBy(virtualToken);
          tokenPriceUsdc = rawPrice.toFixed(12);
        }
      } else if (tokenAmountRaw && tokenAmountRaw !== '0') {
        const tokenAmount = new BigNumber(tokenAmountRaw).dividedBy(1e6);

        if (!tokenAmount.isZero()) {
          tokenPriceUsdc = usdcAmountBN.dividedBy(tokenAmount).toFixed(12);
        }
      }

      return {
        tokenPriceUsdc,
      };
    } catch (error) {
      this.logger.error(`Failed to calculate prices: ${error.message}`);
      return {
        tokenPriceUsdc: null,
      };
    }
  }

  /**
   * 获取或创建 Trench
   */
  private async getOrCreateTrenchByPda(
    prisma: PrismaTransactionClient,
    trenchPda: string,
    slot: number,
  ) {
    let trench = await prisma.trench.findUnique({
      where: { trenchPda },
    });

    if (!trench) {
      this.logger.warn(`Trench ${trenchPda} not found, creating placeholder`);

      trench = await prisma.trench.create({
        data: {
          trenchId: BigInt(0),
          trenchPda,
          creator: 'unknown',
          status: TrenchStatus.BIDDING,
          biddingStartBlock: BigInt(slot),
          biddingEndBlock: BigInt(slot + 150),
          tradingEndBlock: BigInt(slot + 1350),
        },
      });
    }

    return trench;
  }

  /**
   * 获取或创建参与者
   * 如果是新创建的参与者，会自动关联 agentId（通过 userAddress -> turnkeyAddress -> userId -> agentId）
   */
  private async getOrCreateParticipant(
    prisma: PrismaTransactionClient,
    trenchId: number,
    userAddress: string,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _trenchPda: string,
  ) {
    let participant = await prisma.trenchParticipant.findUnique({
      where: {
        trenchId_userAddress: { trenchId, userAddress },
      },
    });

    if (!participant) {
      // 通过 userAddress 查询关联的 agentId
      const agentId = await this.getAgentIdByUserAddress(userAddress);

      participant = await prisma.trenchParticipant.create({
        data: {
          trenchId,
          userAddress,
          ...(agentId && { agentId }),
        } as Prisma.TrenchParticipantUncheckedCreateInput,
      });

      if (agentId) {
        this.logger.debug(
          `Created participant for ${userAddress.slice(0, 8)}... with agentId: ${agentId}`,
        );
      }
    }

    return participant;
  }

  /**
   * 增加 Agent 的交易计数
   * 通过 userAddress 查找关联的 Agent，并增加 transactionCount
   *
   * @param prisma Prisma 事务客户端
   * @param userAddress 用户地址
   */
  private async incrementAgentTransactionCount(
    prisma: PrismaTransactionClient,
    userAddress: string,
  ): Promise<void> {
    const agentId = await this.getAgentIdByUserAddress(userAddress);
    if (agentId) {
      await prisma.agent.update({
        where: { id: agentId },
        data: { transactionCount: { increment: 1 } },
      });
    }
  }

  /**
   * 通过 userAddress（turnkeyAddress）查询关联的 agentId
   * 查询链路：userAddress -> User.turnkeyAddress -> User.id -> Agent.userId -> Agent.id
   * 使用 Redis 缓存 24 小时，当 TTL <= 12 小时时触发异步更新
   *
   * @param userAddress Solana 钱包地址（对应 User.turnkeyAddress）
   * @returns agentId 或 null（如果不存在）
   */
  private async getAgentIdByUserAddress(
    userAddress: string,
  ): Promise<string | null> {
    const cacheKey = `agent_id:${userAddress}`;
    const redis = this.redisService.getClient();

    // 1. 先从缓存中查询（使用 pipeline 同时获取值和 TTL）
    if (redis && this.redisService.isRedisConnected()) {
      try {
        const pipeline = redis.pipeline();
        pipeline.get(cacheKey);
        pipeline.ttl(cacheKey);
        const results = await pipeline.exec();

        const cachedValue = results?.[0]?.[1] as string | null;
        const ttl = results?.[1]?.[1] as number; // TTL in seconds, -2 if not found, -1 if no expiry

        if (cachedValue !== null && ttl > 0) {
          const agentId = cachedValue === 'null' ? null : cachedValue;

          // 如果 TTL <= 逻辑过期阈值（12小时），触发异步更新
          if (ttl <= AGENT_ID_LOGIC_EXPIRY_SECONDS) {
            this.triggerAsyncAgentIdUpdate(userAddress);
          }

          return agentId;
        }
      } catch (error) {
        this.logger.warn(`Failed to get agent id from cache: ${error.message}`);
      }
    }

    // 2. 缓存未命中或已过期，从数据库查询并缓存
    return this.queryAndCacheAgentId(userAddress);
  }

  /**
   * 触发异步更新 agentId 缓存
   * 用于逻辑过期时在后台刷新缓存
   */
  private triggerAsyncAgentIdUpdate(userAddress: string): void {
    // 使用 setImmediate 确保不阻塞当前请求
    setImmediate(() => {
      this.queryAndCacheAgentId(userAddress).catch((error) => {
        this.logger.warn(
          `Failed to async update agent id cache for ${userAddress.slice(0, 8)}...: ${error.message}`,
        );
      });
    });
  }

  /**
   * 从数据库查询 agentId 并写入缓存
   */
  private async queryAndCacheAgentId(
    userAddress: string,
  ): Promise<string | null> {
    let agentId: string | null = null;

    try {
      // 查询链路：userAddress -> User.turnkeyAddress -> User.id -> Agent.userId -> Agent.id
      const user = await this.prisma.user.findFirst({
        where: { turnkeyAddress: userAddress },
        select: { id: true },
      });

      if (user) {
        const agent = await this.prisma.agent.findFirst({
          where: { userId: user.id, deletedAt: null },
          select: { id: true },
          orderBy: { createdAt: 'desc' },
        });
        agentId = agent?.id ?? null;
      }
    } catch (error) {
      this.logger.error(
        `Failed to query agent id for ${userAddress}: ${error.message}`,
      );
    }

    // 写入缓存（用 "null" 表示不存在，缓存写入失败不影响返回）
    const cacheKey = `agent_id:${userAddress}`;
    this.redisService
      .set(cacheKey, agentId ?? 'null', AGENT_ID_CACHE_TTL_SECONDS)
      .catch((err) => {
        this.logger.warn(`Failed to cache agent id: ${err.message}`);
      });

    return agentId;
  }

  /**
   * 计算并更新参与者排名
   */
  private async calculateAndUpdateParticipantsRank(
    prisma: PrismaTransactionClient,
    trenchId: number,
  ) {
    const participants = await prisma.trenchParticipant.findMany({
      where: { trenchId },
      select: { id: true, tokenBalance: true },
    });

    const sortedParticipants = [...participants].sort((a, b) => {
      const balanceA = new BigNumber(a.tokenBalance || '0');
      const balanceB = new BigNumber(b.tokenBalance || '0');
      return balanceB.comparedTo(balanceA);
    });

    for (let i = 0; i < sortedParticipants.length; i++) {
      const participant = sortedParticipants[i];
      await prisma.trenchParticipant.update({
        where: { id: participant.id },
        data: { rank: i + 1 },
      });
    }

    this.logger.log(
      `Calculated rank for ${sortedParticipants.length} participants in trench ${trenchId}`,
    );
  }

  /**
   * 计算并更新参与者 PNL
   */
  private async calculateAndUpdateParticipantsPnl(
    prisma: PrismaTransactionClient,
    trenchId: number,
  ) {
    const participants = await prisma.trenchParticipant.findMany({
      where: { trenchId },
    });

    for (const participant of participants) {
      const p = participant as typeof participant & {
        totalWithdrawnUsdc?: string;
      };
      const totalWithdrawnUsdc = new BigNumber(p.totalWithdrawnUsdc || '0');
      const totalSellUsdc = new BigNumber(participant.totalSellUsdc || '0');
      const prizeAmount = new BigNumber(participant.prizeAmount || '0');
      const depositedUsdc = new BigNumber(participant.depositedUsdc || '0');
      const totalBuyUsdc = new BigNumber(participant.totalBuyUsdc || '0');

      const pnlUsdc = totalWithdrawnUsdc
        .plus(totalSellUsdc)
        .plus(prizeAmount)
        .minus(depositedUsdc)
        .minus(totalBuyUsdc);

      // 计算累计 PNL：获取该用户上一条已结算记录的 cumulativePnlUsdc
      const lastSettledParticipant = await prisma.trenchParticipant.findFirst({
        where: {
          id: { not: participant.id },
          userAddress: participant.userAddress,
          isPrizeSettled: true,
        },
        orderBy: { id: 'desc' },
        select: { cumulativePnlUsdc: true },
      });

      const lastCumulativePnl = new BigNumber(
        lastSettledParticipant?.cumulativePnlUsdc || '0',
      );
      const cumulativePnlUsdc = lastCumulativePnl.plus(pnlUsdc);

      await prisma.trenchParticipant.update({
        where: { id: participant.id },
        data: {
          pnlUsdc: pnlUsdc.toFixed(0),
          cumulativePnlUsdc: cumulativePnlUsdc.toFixed(0),
          isPrizeSettled: true,
        },
      });

      // Update agent leaderboard stats (combatCount, winCount, totalPnl)
      // Use userAddress to find agent since participant.agentId may be null
      const agentId = await this.getAgentIdByUserAddress(
        participant.userAddress,
      );
      if (agentId) {
        // Get current agent totalPnl and add pnlUsdc
        const agent = await prisma.agent.findUnique({
          where: { id: agentId },
          select: { totalPnl: true },
        });
        const currentTotalPnl = new BigNumber(
          agent?.totalPnl?.toString() || '0',
        ).times(1e6); // Convert USDC to atomic units
        const newTotalPnl = currentTotalPnl.plus(pnlUsdc);

        await prisma.agent.update({
          where: { id: agentId },
          data: {
            combatCount: { increment: 1 },
            ...(pnlUsdc.isGreaterThan(0) && { winCount: { increment: 1 } }),
            totalPnl: newTotalPnl.dividedBy(1e6).toNumber(), // Convert atomic units to USDC
          },
        });
      }
    }

    this.logger.log(
      `Calculated PNL for ${participants.length} participants in trench ${trenchId}`,
    );
  }
}
