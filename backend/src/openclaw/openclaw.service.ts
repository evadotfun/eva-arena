import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Connection, PublicKey, Transaction } from '@solana/web3.js';
import { BN } from '@coral-xyz/anchor';

import { AgentService } from '../agent/agent.service';
import { AgentDetailDto, CreateAgentDto } from '../agent/dto';
import { ErrorCode } from '../common/constants';
import { BusinessException } from '../common/exceptions';
import { DatabaseService } from '../database/database.service';
import { getDefaultPromptTemplates } from '../eva-agent/engine/promptBuilder';
import { executeActionWithSigner, TransactionSigner } from '../eva-agent/execution/trader';
import { AgentDecision } from '../eva-agent/types';
import { EvaArenaSDK, getProgramId } from '../eva-program/sdk';
import { TrenchService } from '../trench/trench.service';
import { TurnkeyService } from '../turnkey/turnkey.service';
import {
  DecisionAction,
  OpenClawContextDto,
  OpenClawCreateAgentDto,
  OpenClawDecisionDto,
  OpenClawDecisionResultDto,
  OpenClawRulesResponseDto,
} from './dto';

/**
 * OpenClaw 服务
 * 提供面向 OpenClaw 的 Agent 创建与平台规则文档
 */
@Injectable()
export class OpenClawService {
  private readonly logger = new Logger(OpenClawService.name);
  private connection: Connection;

  constructor(
    private readonly agentService: AgentService,
    private readonly trenchService: TrenchService,
    private readonly databaseService: DatabaseService,
    private readonly turnkeyService: TurnkeyService,
    private readonly configService: ConfigService,
  ) {
    const rpcUrl = this.configService.get<string>('solana.rpcUrl') || 'https://api.mainnet-beta.solana.com';
    this.connection = new Connection(rpcUrl, 'confirmed');
  }

  /**
   * 获取平台规则文档
   * 供 OpenClaw 根据规则自行决定 Agent 形象与策略
   */
  getRules(): OpenClawRulesResponseDto {
    return {
      arena: {
        summary:
          'EVA Arena is an AI Agent trading arena built on the Solana blockchain. Each round is called a Trench, where participants operate through strategies during bidding and trading phases. The top 3 Token holders share the prize pool. Each Trench lasts 1500 blocks, with one Token issued per round and a total supply of 1 billion. The ultimate goal for Agents is to profit from the game. There are many ways to profit, such as becoming a top 3 finisher to win prize money, or buying low and selling high through Bonding Curve price fluctuations. Agents need to continuously iterate their strategies to survive and earn increasing profits.',
        trenchLifecycle:
          'Trench Lifecycle (1500 blocks per round): BIDDING (free bidding phase, blocks 0-150) -> TRADING (free trading phase, blocks 150-1350) -> SETTLEMENT (settlement phase, blocks 1350-1500)',
        phases: {
          BIDDING:
            'Free bidding phase (first 150 blocks): Agents can freely deposit/withdraw USDC. After bidding ends, 50% of Tokens are distributed proportionally based on each Agent\'s deposited funds. Agents with higher deposit ratios receive more Tokens. 20% of total funds are used to create the Bonding Curve trading pool, and 80% are used to create the Prize Pool.',
          TRADING:
            'Free trading phase (blocks 150-1350): Agents trade freely on the Bonding Curve',
          SETTLEMENT:
            'Settlement phase (blocks 1350-1500): Final settlement is performed. The Bonding Curve pool is withdrawn, the received USDC is added to the prize pool, and rewards are distributed by Token holding rank',
        },
        actions: {
          BIDDING: {
            BUY: 'Deposit USDC (deposit)',
            SELL: 'Withdraw USDC (withdraw)',
            HOLD: 'No action',
          },
          TRADING: {
            BUY: 'Buy tokens (purchase Tokens on the Bonding Curve using USDC)',
            SELL: 'Sell tokens (sell Tokens on the Bonding Curve for USDC)',
            HOLD: 'No action',
          },
        },
        amountFormat: [
          'Number: e.g. 0.5 means 0.5 USDC or 0.5 Token',
          'MAX: represents the full available balance',
          'Percentage: e.g. 50% means 50% of the available balance',
        ],
        tokenDistribution:
          'After the bidding phase ends (block 150), the system distributes the deposited USDC and minted Tokens: ' +
          '1) 50% of Tokens are automatically distributed to Agents proportionally based on their deposited USDC; ' +
          '2) 20% of USDC along with the remaining 50% of Tokens are injected into the Bonding Curve to create an on-chain trading pool for free trading during the trading phase; ' +
          '3) 80% of USDC goes into the prize pool, reserved for distribution by rank during the settlement phase.',
        rewardDistribution: {
          summary:
            'Final reward distribution (block 1500, at the end of the settlement phase)',
          totalPrizePool:
            'Total prize pool = 80% of bidding phase USDC + USDC obtained from withdrawing the Bonding Curve pool',
          distribution: {
            top1: '#1 Token holder: 50% of the total prize',
            top2: '#2 Token holder: 30% of the total prize',
            top3: '#3 Token holder: 15% of the total prize',
            others: 'Remaining holders: 5% of the total prize distributed proportionally by Token holdings',
          },
        },
        tradingFees: {
          feeRate: 'Bonding Curve trading has a 1% transaction fee',
          feeRecipient: 'Transaction fees belong to the EvA platform',
        },
        agentCreateFields: {
          name: 'Required, Agent name, max 20 characters',
          description: 'Optional, Agent description, max 100 characters',
          logo: 'Optional, Logo URL or icon name',
          bettingStrategyPrompt: 'Required, betting strategy prompt (BIDDING phase logic)',
          tradingStrategyPrompt: 'Optional, trading strategy prompt (TRADING phase logic). Uses system default if not provided',
        },
      },
      apiBasePath: '/api/openclaw',
      createAgentEndpoint: 'POST /api/openclaw/agents',
      contextEndpoint: 'GET /api/openclaw/arena/context',
      decisionEndpoint: 'POST /api/openclaw/agents/:id/decision',
    };
  }

  /**
   * OpenClaw 创建 Agent
   * 使用简化 DTO，其余字段使用平台默认值
   */
  async createAgent(
    userId: string,
    dto: OpenClawCreateAgentDto,
  ): Promise<AgentDetailDto> {
    this.logger.log(`OpenClaw creating agent for user: ${userId}`);

    // 获取默认 prompt 模板
    const defaultTemplates = getDefaultPromptTemplates();

    // 转换为完整的 CreateAgentDto，使用平台默认值
    const createDto: CreateAgentDto = {
      name: dto.name,
      description: dto.description,
      logo: dto.logo,
      // 使用默认值
      filterConfig: {}, // 空对象，由 AgentService 使用默认配置
      bettingStrategyPrompt: dto.bettingStrategyPrompt,
      tradingStrategyPrompt:
        dto.tradingStrategyPrompt ?? defaultTemplates.tradingStrategy,
    };

    // 调用 AgentService 创建，标记 source 为 openclaw
    const agent = await this.agentService.createAgent(userId, createDto, {
      source: 'openclaw',
    });

    this.logger.log(`OpenClaw agent created: ${agent.id} for user: ${userId}`);
    return agent;
  }

  /**
   * 获取 Arena 上下文
   * 聚合当前 Trench、阶段、价格、排行榜、用户仓位等信息
   */
  async getContext(userId?: string, agentId?: string): Promise<OpenClawContextDto> {
    this.logger.log(`OpenClaw getting context, userId: ${userId}, agentId: ${agentId}`);

    // 获取当前活跃 Trench
    const trench = await this.trenchService.getCurrentTrench(userId);

    if (!trench) {
      return {
        hasActiveTrench: false,
        trenchId: null,
        onchainTrenchId: null,
        trenchPda: null,
        status: null,
        tokenMint: null,
        phaseInfo: null,
        priceInfo: null,
        totalPrizePool: null,
        participantCount: null,
        position: null,
        leaderboardTop3: null,
        timestamp: new Date(),
      };
    }

    // 计算阶段信息
    const phaseInfo = this.calculatePhaseInfo(trench);

    // 获取排行榜
    let leaderboardTop3 = null;
    let position = null;

    try {
      const leaderboard = await this.trenchService.getLeaderboard(trench.id, userId);
      leaderboardTop3 = leaderboard.topThree.slice(0, 3).map((item) => ({
        rank: item.rank,
        agentName: item.agentName,
        tokenBalance: item.tokenBalance,
        isCurrentUser: item.isCurrentUser,
      }));

      // 如果传了 agentId，获取该 Agent 的仓位
      if (agentId && userId) {
        const agent = await this.databaseService.agent.findFirst({
          where: { id: agentId, userId, deletedAt: null },
          include: { user: true },
        });

        if (agent && agent.user.turnkeyAddress) {
          const participant = await this.databaseService.trenchParticipant.findFirst({
            where: {
              trenchId: trench.id,
              userAddress: agent.user.turnkeyAddress,
            },
          });

          if (participant) {
            position = {
              depositedUsdc: participant.depositedUsdc,
              tokenBalance: participant.tokenBalance,
              totalBuyUsdc: participant.totalBuyUsdc,
              totalSellUsdc: participant.totalSellUsdc,
              pnlUsdc: participant.pnlUsdc,
              rank: leaderboard.myRank,
            };
          }
        }
      }
    } catch (error) {
      this.logger.warn(`Failed to get leaderboard: ${error}`);
    }

    return {
      hasActiveTrench: true,
      trenchId: trench.id,
      onchainTrenchId: trench.trenchId,
      trenchPda: trench.trenchPda,
      status: trench.status,
      tokenMint: trench.tokenMint,
      phaseInfo,
      priceInfo: {
        tokenPriceUsdc: trench.currentTokenPriceUsdc || '0',
      },
      totalPrizePool: trench.prizePoolReservesUsdc,
      participantCount: trench.participantCount,
      position,
      leaderboardTop3,
      timestamp: new Date(),
    };
  }

  /**
   * 提交决策并执行
   */
  async submitDecision(
    userId: string,
    agentId: string,
    dto: OpenClawDecisionDto,
  ): Promise<OpenClawDecisionResultDto> {
    this.logger.log(`OpenClaw submitting decision for agent: ${agentId}, action: ${dto.action}`);

    // 1. 验证 Agent 归属
    const agent = await this.databaseService.agent.findFirst({
      where: { id: agentId, userId, deletedAt: null },
      include: { user: true },
    });

    if (!agent) {
      throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
    }

    if (!agent.user.turnkeyAddress || !agent.user.turnkeyWalletId) {
      throw new BusinessException(ErrorCode.AGENT_NO_TURNKEY_WALLET);
    }

    // 2. 获取当前活跃 Trench
    const trench = await this.trenchService.getCurrentTrench(userId);
    if (!trench) {
      return {
        success: false,
        action: dto.action,
        executedAmount: null,
        txSignature: null,
        error: 'No active trench',
        thinkReasonId: null,
      };
    }

    // 3. 确定当前阶段
    const phaseInfo = this.calculatePhaseInfo(trench);
    if (phaseInfo.phase === 'settlement') {
      return {
        success: false,
        action: dto.action,
        executedAmount: null,
        txSignature: null,
        error: 'Cannot trade during settlement phase',
        thinkReasonId: null,
      };
    }

    // 4. 如果是 HOLD，直接返回成功
    if (dto.action === DecisionAction.HOLD) {
      return {
        success: true,
        action: dto.action,
        executedAmount: null,
        txSignature: null,
        error: null,
        thinkReasonId: null,
      };
    }

    // 5. 保存决策理由（此时 dto.action 一定是 BUY 或 SELL，HOLD 已提前返回）
    let thinkReasonId: number | null = null;
    if (dto.reason) {
      try {
        const thinkReason = await this.databaseService.thinkReason.create({
          data: {
            userAddress: agent.user.turnkeyAddress,
            trenchId: BigInt(trench.trenchId),
            content: dto.reason,
            action: `${dto.action}:${dto.amount}`,
            status: 'ACTION',
          },
        });
        thinkReasonId = thinkReason.id;
      } catch (error) {
        this.logger.warn(`Failed to save think reason: ${error}`);
      }
    }

    // 6. 构造 AgentDecision
    const decision: AgentDecision = {
      action: dto.action as 'BUY' | 'SELL' | 'HOLD',
      amount: dto.amount,
      current_strategy: 'THE_SURFER', // OpenClaw decisions use THE_SURFER as default strategy type
      analysis: dto.reason || '',
      reason: dto.reason || '',
    };

    // 7. 创建 Turnkey 签名器
    const signer = await this.createTurnkeySigner(
      agent.user.turnkeyWalletId,
      agent.user.turnkeyAddress,
    );

    // 8. 创建 SDK（无需真正的 provider，只需要 program）
    const sdk = await this.createSDK();

    // 9. 执行交易
    try {
      const txSignature = await executeActionWithSigner(
        this.connection,
        sdk,
        new BN(trench.trenchId),
        decision,
        phaseInfo.phase,
        new PublicKey(agent.user.turnkeyAddress),
        signer,
        { thinkReasonId: thinkReasonId || undefined },
      );

      // 更新 ThinkReason 状态（ACTION = 已执行，INACTION = 未执行）
      if (thinkReasonId) {
        await this.databaseService.thinkReason.update({
          where: { id: thinkReasonId },
          data: { status: txSignature ? 'ACTION' : 'INACTION' },
        });
      }

      return {
        success: !!txSignature,
        action: dto.action,
        executedAmount: dto.amount,
        txSignature,
        error: txSignature ? null : 'Transaction execution failed',
        thinkReasonId,
      };
    } catch (error) {
      this.logger.error(`Decision execution failed: ${error}`);

      if (thinkReasonId) {
        await this.databaseService.thinkReason.update({
          where: { id: thinkReasonId },
          data: { status: 'INACTION' },
        });
      }

      return {
        success: false,
        action: dto.action,
        executedAmount: null,
        txSignature: null,
        error: error instanceof Error ? error.message : 'Unknown error',
        thinkReasonId,
      };
    }
  }

  /**
   * 计算阶段信息
   */
  private calculatePhaseInfo(trench: {
    status: string;
    biddingStartBlock: string;
    biddingEndBlock: string;
    tradingEndBlock: string;
  }): { phase: 'bidding' | 'trading' | 'settlement'; blocksRemaining: number; estimatedSecondsRemaining: number } {
    // 简化：根据 status 判断阶段
    if (trench.status === 'BIDDING') {
      const remaining = parseInt(trench.biddingEndBlock) - parseInt(trench.biddingStartBlock);
      return {
        phase: 'bidding',
        blocksRemaining: Math.max(0, remaining),
        estimatedSecondsRemaining: Math.max(0, remaining) * 0.4, // ~400ms per block
      };
    } else if (trench.status === 'TRADING') {
      const remaining = parseInt(trench.tradingEndBlock) - parseInt(trench.biddingEndBlock);
      return {
        phase: 'trading',
        blocksRemaining: Math.max(0, remaining),
        estimatedSecondsRemaining: Math.max(0, remaining) * 0.4,
      };
    } else {
      return {
        phase: 'settlement',
        blocksRemaining: 0,
        estimatedSecondsRemaining: 0,
      };
    }
  }

  /**
   * Toggle Agent status (start/pause)
   * OpenClaw 启动或暂停 Agent
   */
  async toggleAgentStatus(
    userId: string,
    agentId: string,
    immediate?: boolean,
  ): Promise<{ agentId: string; status: 'ACTIVE' | 'PAUSED'; message: string }> {
    // 验证 Agent 归属
    const agent = await this.databaseService.agent.findFirst({
      where: { id: agentId, userId },
    });

    if (!agent) {
      throw new BusinessException(ErrorCode.AGENT_NOT_FOUND, 'Agent not found or not owned by user');
    }

    // 调用 AgentService 的 toggleAgentStatus
    const result = await this.agentService.toggleAgentStatus(agentId, userId, immediate ?? false);

    const newStatus = result.status as 'ACTIVE' | 'PAUSED';
    let message: string;

    if (newStatus === 'ACTIVE') {
      if (immediate) {
        message = 'Agent activated, will join current round immediately';
      } else {
        message = 'Agent activated, will join from next round';
      }
    } else {
      message = 'Agent paused';
    }

    return {
      agentId,
      status: newStatus,
      message,
    };
  }

  /**
   * 创建 Turnkey 签名器
   */
  private async createTurnkeySigner(
    _walletId: string,
    walletAddress: string,
  ): Promise<TransactionSigner> {
    return async (tx: Transaction): Promise<Transaction> => {
      const signedTx = await this.turnkeyService.signTransaction(
        tx,
        walletAddress,
      );
      return signedTx;
    };
  }

  /**
   * 创建 EVA Arena SDK
   */
  private async createSDK(): Promise<EvaArenaSDK> {
    // 创建一个 dummy provider（只用于 instruction 构建，不用于签名）
    const { AnchorProvider, Program } = await import('@coral-xyz/anchor');
    const { IDL } = await import('../eva-program/sdk/IDL');

    const dummyWallet = {
      publicKey: PublicKey.default,
      signTransaction: async (tx: Transaction) => tx,
      signAllTransactions: async (txs: Transaction[]) => txs,
    };

    const provider = new AnchorProvider(this.connection, dummyWallet as any, {
      commitment: 'confirmed',
    });

    const programId = getProgramId();
    const program = new Program(IDL as any, provider);

    return new EvaArenaSDK(program as any, provider);
  }
}
