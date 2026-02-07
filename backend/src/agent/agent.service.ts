import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import {
  createBurnInstruction,
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import { PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import BigNumber from 'bignumber.js';
import Redis from 'ioredis';

import { ErrorCode, REDIS_KEY } from '../common/constants';
import { BusinessException } from '../common/exceptions';
import { SolanaRpcService } from '../common/service';
import { DatabaseService } from '../database/database.service';
import { getDefaultPromptTemplates } from '../eva-agent/engine/promptBuilder';
import {
  AgentStatusChangeEvent,
  AgentStrategyUpdateEvent,
  EventBusChannel,
  EventBusService,
} from '../realtime/event-bus.service';
import { parseRedisUrl, RedisService } from '../redis';
import { TurnkeyService } from '../turnkey/turnkey.service';
import {
  AgentDepositDto,
  AgentDetailDto,
  AgentItemDto,
  AgentListQueryDto,
  AgentPanelDto,
  AgentStatus,
  AgentTrenchDetailResponseDto,
  AgentTrenchListResponseDto,
  AgentTrenchQueryDto,
  AgentWithdrawDto,
  AgentWithdrawResponseDto,
  CreateAgentDto,
  PreviewReclaimRentResponseDto,
  ReclaimableTokenAccountDto,
  ReclaimRentResponseDto,
  ThinkReasonItemDto,
  ThinkReasonListResponseDto,
  ThinkReasonQueryDto,
  TransactionListResponseDto,
  TransactionQueryDto,
  TransactionType,
  TrenchStatus,
  UpdateAgentDto,
} from './dto';

// import { EvaContractService } from './eva-contract.service';

// Cache configuration
const PNL_CACHE_TTL_SECONDS = 10; // Redis TTL: 10 seconds
const PNL_LOGIC_EXPIRY_SECONDS = 5; // Logic expiry: trigger async update when TTL < 5 seconds
const PNL_CACHE_KEY_PREFIX = 'agent:pnl:';

@Injectable()
export class AgentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgentService.name);

  // Redis client for PnL cache
  private redis: Redis | null = null;
  private isRedisConnected = false;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly solanaRpcService: SolanaRpcService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly turnkeyService: TurnkeyService,
    private readonly eventBusService: EventBusService,
  ) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('redis.url');
    if (!redisUrl) {
      this.logger.warn(
        'Redis URL not configured, Agent PnL cache will use in-memory fallback',
      );
      return;
    }

    try {
      const options = parseRedisUrl(redisUrl, {
        maxRetriesPerRequest: 3,
        lazyConnect: true,
      });
      this.redis = new Redis(options);
      await this.redis.connect();
      this.isRedisConnected = true;
      this.logger.log(
        `AgentService connected to Redis for PnL cache (db: ${options.db})`,
      );
    } catch (error) {
      this.logger.error(`Failed to connect to Redis: ${error.message}`);
    }
  }

  async onModuleDestroy() {
    if (this.redis) {
      this.redis.disconnect();
    }
  }

  /**
   * Get user's USDC balance from RPC (using user's turnkey wallet)
   * @param turnkeyAddress User's turnkey wallet address
   * @returns Balance in USDC (human readable)
   */
  async getUserBalance(turnkeyAddress: string): Promise<number> {
    if (!turnkeyAddress) {
      return 0;
    }
    return this.solanaRpcService.getUsdcBalance(turnkeyAddress);
  }

  // ============== Agent PnL Cache Methods (Redis) ==============

  /**
   * Get Redis cache key for agent PnL
   */
  private getPnlCacheKey(agentId: string): string {
    return `${PNL_CACHE_KEY_PREFIX}${agentId}`;
  }

  /**
   * Get cached PnL for an agent with dual expiration logic using Redis TTL
   * - TTL > 5s: return cached value
   * - TTL <= 5s: return cached value + trigger async update
   * - TTL = -2 (not found) or -1 (no expiry): calculate fresh value
   * @param agentId - Agent ID
   * @returns PnL in USDC
   */
  async getAgentPnlWithCache(agentId: string): Promise<number> {
    if (!this.isRedisConnected || !this.redis) {
      return this.calculateAgentPnl(agentId);
    }

    try {
      const key = this.getPnlCacheKey(agentId);

      // Get value and TTL in pipeline for efficiency
      const pipeline = this.redis.pipeline();
      pipeline.get(key);
      pipeline.ttl(key);
      const results = await pipeline.exec();

      const cachedValue = results?.[0]?.[1] as string | null;
      const ttl = results?.[1]?.[1] as number; // TTL in seconds, -2 if not found, -1 if no expiry

      if (cachedValue !== null && ttl > 0) {
        const pnlUsdc = parseFloat(cachedValue);

        // If TTL <= logic expiry threshold, trigger async update
        if (ttl <= PNL_LOGIC_EXPIRY_SECONDS) {
          this.triggerAsyncPnlUpdate(agentId);
        }

        return pnlUsdc;
      }

      // Cache miss or expired - calculate fresh value
      const pnlUsdc = await this.calculateAgentPnl(agentId);
      await this.setPnlCache(agentId, pnlUsdc);

      // Also update the database asynchronously
      this.updateAgentPnlInDb(agentId, pnlUsdc).catch((err) => {
        this.logger.warn(
          `Failed to update agent ${agentId} PnL in DB: ${err.message}`,
        );
      });

      return pnlUsdc;
    } catch (error) {
      this.logger.warn(
        `Redis cache error for agent ${agentId}: ${error.message}`,
      );
      return this.calculateAgentPnl(agentId);
    }
  }

  /**
   * Set PnL value in Redis with TTL
   */
  private async setPnlCache(agentId: string, pnlUsdc: number): Promise<void> {
    if (!this.isRedisConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getPnlCacheKey(agentId);
      await this.redis.set(
        key,
        pnlUsdc.toString(),
        'EX',
        PNL_CACHE_TTL_SECONDS,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to set PnL cache for agent ${agentId}: ${error.message}`,
      );
    }
  }

  /**
   * Calculate agent's total PnL by summing all TrenchParticipant pnlUsdc
   * Match by turnkeyAddress (userAddress in TrenchParticipant) since agentId may not be set
   * @param agentId - Agent ID
   * @returns Total PnL in USDC
   */
  private async calculateAgentPnl(agentId: string): Promise<number> {
    // Get agent with user info to get turnkeyAddress
    const agent = await this.databaseService.agent.findUnique({
      where: { id: agentId },
      include: { user: true },
    });

    if (!agent?.user?.turnkeyAddress) {
      return 0;
    }

    // Match by userAddress (turnkeyAddress) instead of agentId
    const participants = await this.databaseService.trenchParticipant.findMany({
      where: { userAddress: agent.user.turnkeyAddress },
      select: { pnlUsdc: true },
    });

    if (participants.length === 0) {
      return 0;
    }

    // Sum all pnlUsdc values (stored as USDC atomic units string)
    const totalPnlAtomicUnits = participants.reduce((sum, p) => {
      const pnl = new BigNumber(p.pnlUsdc || '0');
      return sum.plus(pnl);
    }, new BigNumber(0));

    // Convert atomic units to USDC (6 decimals)
    return totalPnlAtomicUnits.dividedBy(1e6).toNumber();
  }

  /**
   * Trigger an async update for agent PnL (non-blocking)
   * @param agentId - Agent ID
   */
  private triggerAsyncPnlUpdate(agentId: string): void {
    // Run async update without blocking
    this.calculateAgentPnl(agentId)
      .then(async (pnlUsdc) => {
        await this.setPnlCache(agentId, pnlUsdc);
        await this.updateAgentPnlInDb(agentId, pnlUsdc);
      })
      .catch((err) => {
        this.logger.warn(
          `Async PnL update failed for agent ${agentId}: ${err.message}`,
        );
      });
  }

  /**
   * Update agent's totalPnl in database
   * @param agentId - Agent ID
   * @param pnlUsdc - PnL in USDC
   */
  private async updateAgentPnlInDb(
    agentId: string,
    pnlUsdc: number,
  ): Promise<void> {
    await this.databaseService.agent.update({
      where: { id: agentId },
      data: { totalPnl: pnlUsdc },
    });
    this.logger.debug(`Updated agent ${agentId} totalPnl to ${pnlUsdc} USDC`);
  }

  /**
   * Invalidate PnL cache for an agent (call when PnL changes)
   * @param agentId - Agent ID
   */
  async invalidatePnlCache(agentId: string): Promise<void> {
    if (!this.isRedisConnected || !this.redis) {
      return;
    }

    try {
      const key = this.getPnlCacheKey(agentId);
      await this.redis.del(key);
    } catch (error) {
      this.logger.warn(
        `Failed to invalidate PnL cache for agent ${agentId}: ${error.message}`,
      );
    }
  }

  // ============== Agent Status Helper Methods ==============

  /**
   * 缓存当前活跃的 trench ID（避免重复查询数据库）
   */
  private currentActiveTrenchIdCache: bigint | null = null;
  private currentActiveTrenchIdCacheTime: number = 0;
  private readonly TRENCH_ID_CACHE_TTL_MS = 5000; // 5秒缓存

  /**
   * 获取当前活跃的 Trench ID (BIDDING 或 TRADING 状态)
   * 使用内存缓存，避免频繁查询数据库
   */
  private async getCurrentActiveTrenchId(): Promise<bigint | null> {
    const now = Date.now();
    // 如果缓存有效，直接返回
    if (
      this.currentActiveTrenchIdCacheTime > 0 &&
      now - this.currentActiveTrenchIdCacheTime < this.TRENCH_ID_CACHE_TTL_MS
    ) {
      return this.currentActiveTrenchIdCache;
    }

    try {
      const currentTrench = await this.databaseService.trench.findFirst({
        // where: {
        //   status: { in: ['BIDDING', 'TRADING'] },
        // },
        orderBy: { createdAt: 'desc' },
        select: { trenchId: true },
      });

      this.currentActiveTrenchIdCache = currentTrench?.trenchId ?? null;
      this.currentActiveTrenchIdCacheTime = now;
      return this.currentActiveTrenchIdCache;
    } catch (error) {
      this.logger.warn(`获取当前活跃 Trench ID 失败: ${error.message}`);
      return null;
    }
  }

  /**
   * 获取 Agent 的显示状态
   * 如果 Agent 状态是 ACTIVE 但 skipTrenchId = 当前活跃的 trench ID，返回 WAITING
   * @param agent - Agent 对象，必须包含 status 和 skipTrenchId 字段
   * @param currentTrenchId - 可选的当前活跃 trench ID，如果不传则自动获取
   */
  private getAgentStatus(
    agent: { status: string; skipTrenchId?: bigint | null },
    currentTrenchId: bigint | null,
  ): AgentStatus {
    if (agent.status !== 'ACTIVE') {
      return agent.status as AgentStatus;
    }

    if (
      agent.skipTrenchId !== null &&
      agent.skipTrenchId !== undefined &&
      currentTrenchId !== null &&
      agent.skipTrenchId === currentTrenchId
    ) {
      return AgentStatus.WAITING;
    }

    return AgentStatus.ACTIVE;
  }

  /**
   * Get list of agents for a specific user (no pagination)
   */
  async getAgentsByUserId(
    userId: string,
    query: AgentListQueryDto,
  ): Promise<AgentItemDto[]> {
    try {
      const where: Prisma.AgentWhereInput = { userId };

      if (query.status) {
        where.status = query.status as any;
      }
      // Get agents with user info
      const agents = await this.databaseService.agent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: { user: true },
      });

      // Get cached PnL for all agents in parallel and get current trench ID
      const [pnlValues, currentTrenchId] = await Promise.all([
        Promise.all(agents.map((agent) => this.getAgentPnlWithCache(agent.id))),
        this.getCurrentActiveTrenchId(),
      ]);

      return agents.map((agent, index) => ({
        id: agent.id,
        userId: agent.userId,
        name: agent.name,
        description: agent.description,
        logo: agent.logo,
        turnkeyAddress: agent.user.turnkeyAddress ?? '',
        frequency: agent.frequency,
        status: this.getAgentStatus(agent as any, currentTrenchId),
        dataSourceConfig: agent.dataSourceConfig,
        filterConfig: agent.filterConfig,
        bettingStrategyPrompt: agent.bettingStrategyPrompt,
        tradingStrategyPrompt: agent.tradingStrategyPrompt,
        llmProvider: agent.llmProvider as any,
        llmModel: agent.llmModel,
        totalPnl: pnlValues[index],
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      }));
    } catch (error) {
      this.logger.error('Failed to get agents', error);
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Get agent by ID (with user verification)
   */
  async getAgentById(id: string, userId: string): Promise<AgentDetailDto> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: { id },
        include: { user: true },
      });

      if (!agent) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      // Verify the agent belongs to the user
      if (agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      const turnkeyAddress = agent.user.turnkeyAddress ?? '';

      // Get cached PnL and current trench ID in parallel
      const [totalPnl, currentTrenchId] = await Promise.all([
        this.getAgentPnlWithCache(agent.id),
        this.getCurrentActiveTrenchId(),
      ]);

      return {
        id: agent.id,
        userId: agent.userId,
        name: agent.name,
        description: agent.description,
        logo: agent.logo,
        turnkeyAddress,
        frequency: agent.frequency,
        status: this.getAgentStatus(agent as any, currentTrenchId),
        dataSourceConfig: agent.dataSourceConfig,
        filterConfig: agent.filterConfig,
        llmProvider: agent.llmProvider as any,
        llmModel: agent.llmModel,
        llmApiKey: agent.llmApiKey
          ? this.maskApiKey(agent.llmApiKey)
          : undefined,
        llmApiEndpoint: agent.llmApiEndpoint,
        llmTemperature: agent.llmTemperature
          ? parseFloat(agent.llmTemperature.toString())
          : undefined,
        llmMaxTokens: agent.llmMaxTokens,
        bettingStrategyPrompt: agent.bettingStrategyPrompt,
        tradingStrategyPrompt: agent.tradingStrategyPrompt,
        notificationConfig: agent.notificationConfig,
        autoPauseEnabled: agent.autoPauseEnabled,
        autoPauseThreshold: agent.autoPauseThreshold
          ? parseFloat(agent.autoPauseThreshold.toString())
          : undefined,
        totalDeposited: parseFloat(agent.totalDeposited.toString()),
        totalWithdrawn: parseFloat(agent.totalWithdrawn.toString()),
        totalPnl,
        creationFee: parseFloat(agent.creationFee.toString()),
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to get agent by id: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Create a new agent
   * Note: In production, the smart contract call should be handled by the frontend
   * using the user's wallet. The backend should verify the transaction after it's confirmed.
   *
   * 限制：每个用户只能创建一个 Agent
   * 使用 Redis 分布式锁防止并发创建
   */
  async createAgent(
    userId: string,
    dto: CreateAgentDto,
    options?: { source?: 'web' | 'openclaw' },
  ): Promise<AgentDetailDto> {
    // 使用 Redis 分布式锁防止同一用户并发创建多个 Agent
    const lockKey = REDIS_KEY.AGENT_CREATE_LOCK(userId);

    return this.redisService.withLock(
      lockKey,
      async () => {
        return this.doCreateAgent(userId, dto, options);
      },
      {
        ttlSeconds: 10, // 锁过期时间 10 秒
        throwOnLockFail: true,
        errorCode: ErrorCode.OPERATION_LOCKED,
      },
    );
  }

  /**
   * 实际创建 Agent 的逻辑（在 Redis 锁保护下执行）
   */
  private async doCreateAgent(
    userId: string,
    dto: CreateAgentDto,
    options?: { source?: 'web' | 'openclaw' },
  ): Promise<AgentDetailDto> {
    try {
      // Get user's turnkey address (created on first login)
      const user = await this.databaseService.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw new BusinessException(ErrorCode.USER_NOT_FOUND);
      }

      const turnkeyAddress = user.turnkeyAddress ?? '';

      const existingUserAgent = await this.databaseService.agent.findFirst({
        where: { userId },
      });

      if (existingUserAgent) {
        throw new BusinessException(ErrorCode.AGENT_LIMIT_EXCEEDED);
      }

      // ========== 收取创建手续费 ==========
      const creationFee =
        this.configService.get<number>('agent.creationFee') ?? 0.1;
      const feeRecipient =
        this.configService.get<string>('agent.feeRecipient') ?? '';

      // 如果配置了收款地址，则收取手续费
      if (feeRecipient) {
        await this.collectCreationFee(
          turnkeyAddress,
          feeRecipient,
          creationFee,
        );
      } else {
        this.logger.warn(
          'Agent creation fee recipient not configured, skipping fee collection',
        );
      }
      // ========== 手续费收取完成 ==========

      // Prepare default data source config if not provided
      const defaultDataSourceConfig = {
        useOfficial: true,
        kline: true,
        indicators: ['EMA', 'MACD', 'KDJ'],
        holders: true,
        tokenMetadata: true,
      };

      // Use the default prompt templates from promptBuilder
      const defaultTemplates = getDefaultPromptTemplates();

      const source = options?.source ?? 'web';

      const agent = await this.databaseService.agent.create({
        data: {
          userId,
          source,
          name: dto.name,
          description: dto.description,
          logo: dto.logo,
          frequency: (dto.frequency as any) ?? 'TEN_SECOND', // Fixed at 10 seconds
          status: (dto.status as any) ?? 'PAUSED', // Default to paused
          dataSourceConfig: dto.dataSourceConfig ?? defaultDataSourceConfig,
          filterConfig: dto.filterConfig,
          llmProvider: (dto.llmProvider as any) ?? 'PLATFORM',
          llmModel: dto.llmModel,
          llmApiKey: dto.llmApiKey, // TODO: Encrypt in production
          llmApiEndpoint: dto.llmApiEndpoint,
          llmTemperature: dto.llmTemperature ?? 0.7,
          llmMaxTokens: dto.llmMaxTokens,
          bettingStrategyPrompt:
            dto.bettingStrategyPrompt ?? defaultTemplates.bettingStrategy,
          tradingStrategyPrompt:
            dto.tradingStrategyPrompt ?? defaultTemplates.tradingStrategy,
          notificationConfig: dto.notificationConfig,
          autoPauseEnabled: dto.autoPauseEnabled ?? false,
          autoPauseThreshold: dto.autoPauseThreshold,
          creationFee: creationFee, // 从配置读取手续费
          // Initialize balance fields
          totalDeposited: 0,
          totalWithdrawn: 0,
          totalPnl: 0,
        },
      });

      this.logger.log(`Agent created: ${agent.id} for user: ${userId}`);

      return {
        id: agent.id,
        userId: agent.userId,
        name: agent.name,
        description: agent.description,
        logo: agent.logo,
        turnkeyAddress, // From user
        frequency: agent.frequency,
        status: agent.status as any,
        dataSourceConfig: agent.dataSourceConfig,
        filterConfig: agent.filterConfig,
        llmProvider: agent.llmProvider as any,
        llmModel: agent.llmModel,
        llmApiKey: agent.llmApiKey
          ? this.maskApiKey(agent.llmApiKey)
          : undefined,
        llmApiEndpoint: agent.llmApiEndpoint,
        llmTemperature: agent.llmTemperature
          ? parseFloat(agent.llmTemperature.toString())
          : undefined,
        llmMaxTokens: agent.llmMaxTokens,
        bettingStrategyPrompt: agent.bettingStrategyPrompt,
        tradingStrategyPrompt: agent.tradingStrategyPrompt,
        notificationConfig: agent.notificationConfig,
        autoPauseEnabled: agent.autoPauseEnabled,
        autoPauseThreshold: agent.autoPauseThreshold
          ? parseFloat(agent.autoPauseThreshold.toString())
          : undefined,
        totalDeposited: parseFloat(agent.totalDeposited.toString()),
        totalWithdrawn: parseFloat(agent.totalWithdrawn.toString()),
        totalPnl: parseFloat(agent.totalPnl.toString()),
        creationFee: parseFloat(agent.creationFee.toString()),
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      };
    } catch (error) {
      this.logger.error('Failed to create agent', error);
      if (error instanceof BusinessException) {
        throw error;
      }
      throw new BusinessException(ErrorCode.AGENT_CREATE_FAILED);
    }
  }

  /**
   * 收取 Agent 创建手续费 (USDC)
   * @param turnkeyAddress 用户的 Turnkey 钱包地址
   * @param feeRecipient 手续费收款地址
   * @param feeAmount 手续费金额 (USDC)
   */
  private async collectCreationFee(
    turnkeyAddress: string,
    feeRecipient: string,
    feeAmount: number,
  ): Promise<void> {
    // 1. 检查用户是否有 Turnkey 钱包
    if (!turnkeyAddress) {
      throw new BusinessException(ErrorCode.AGENT_NO_TURNKEY_WALLET);
    }

    // 2. 检查 USDC 余额
    const usdcBalance =
      await this.solanaRpcService.getUsdcBalance(turnkeyAddress);
    this.logger.log(
      `Checking USDC balance for ${turnkeyAddress}: ${usdcBalance} USDC, required: ${feeAmount} USDC`,
    );

    if (usdcBalance < feeAmount) {
      this.logger.warn(
        `Insufficient USDC balance: ${usdcBalance} USDC < ${feeAmount} USDC required`,
      );
      throw new BusinessException(ErrorCode.AGENT_INSUFFICIENT_WALLET_BALANCE);
    }

    // 3. 检查 SOL 余额用于 Gas 费
    const solBalance =
      await this.solanaRpcService.getSolBalance(turnkeyAddress);
    const MIN_GAS_SOL = 0.01;
    if (solBalance < MIN_GAS_SOL) {
      this.logger.warn(
        `Insufficient SOL for gas: ${solBalance} SOL < ${MIN_GAS_SOL} SOL required`,
      );
      throw new BusinessException(ErrorCode.AGENT_INSUFFICIENT_WALLET_BALANCE);
    }

    // 4. 构建 USDC SPL Token 转账交易
    const connection = this.solanaRpcService.getConnection();
    const fromPubkey = new PublicKey(turnkeyAddress);
    const toPubkey = new PublicKey(feeRecipient);
    const usdcMint = new PublicKey(this.configService.get('usdc.mint'));
    const atomicAmount = BigInt(Math.floor(feeAmount * 1e6)); // 转换为 atomic units (6 decimals)

    // 获取源和目标 ATA
    const sourceAta = getAssociatedTokenAddressSync(usdcMint, fromPubkey);
    const destAta = getAssociatedTokenAddressSync(usdcMint, toPubkey);

    const {
      createTransferInstruction,
      createAssociatedTokenAccountIdempotentInstruction,
    } = await import('@solana/spl-token');

    const transaction = new Transaction();

    // 确保目标 ATA 存在
    transaction.add(
      createAssociatedTokenAccountIdempotentInstruction(
        fromPubkey, // payer
        destAta, // ata
        toPubkey, // owner
        usdcMint, // mint
      ),
    );

    // 添加转账指令
    transaction.add(
      createTransferInstruction(sourceAta, destAta, fromPubkey, atomicAmount),
    );

    // 获取最新的 blockhash
    const { blockhash, lastValidBlockHeight } =
      await connection.getLatestBlockhash('confirmed');
    transaction.recentBlockhash = blockhash;
    transaction.feePayer = fromPubkey;

    try {
      // 5. 使用 Turnkey 签名交易
      this.logger.log(
        `Signing USDC fee transfer transaction from ${turnkeyAddress}`,
      );
      const signedTx = await this.turnkeyService.signTransaction(
        transaction,
        turnkeyAddress,
      );

      // 6. 发送交易
      const signature = await connection.sendRawTransaction(
        signedTx.serialize(),
        {
          skipPreflight: false,
          preflightCommitment: 'confirmed',
        },
      );

      this.logger.log(`Fee transfer transaction sent: ${signature}`);

      // 7. 等待确认
      const confirmation = await connection.confirmTransaction(
        {
          signature,
          blockhash,
          lastValidBlockHeight,
        },
        'confirmed',
      );

      if (confirmation.value.err) {
        this.logger.error(
          `Fee transfer failed: ${JSON.stringify(confirmation.value.err)}`,
        );
        throw new BusinessException(ErrorCode.AGENT_FEE_TRANSFER_FAILED);
      }

      this.logger.log(
        `Agent creation fee collected: ${feeAmount} USDC from ${turnkeyAddress} to ${feeRecipient}, tx: ${signature}`,
      );
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to transfer creation fee: ${error.message}`);
      throw new BusinessException(ErrorCode.AGENT_FEE_TRANSFER_FAILED);
    }
  }

  /**
   * Update an existing agent (mainly status, prompt, frequency)
   */
  async updateAgent(
    id: string,
    userId: string,
    dto: UpdateAgentDto,
  ): Promise<AgentDetailDto> {
    try {
      // Check if agent exists and belongs to user
      const existingAgent = await this.databaseService.agent.findFirst({
        where: {
          id,
          deletedAt: null, // Exclude soft-deleted agents
        },
        include: { user: true },
      });

      if (!existingAgent) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      // Verify the agent belongs to the user
      if (existingAgent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      const turnkeyAddress = existingAgent.user.turnkeyAddress ?? '';

      // Prepare update data
      const updateData: any = {};
      if (dto.name !== undefined) updateData.name = dto.name;
      if (dto.description !== undefined)
        updateData.description = dto.description;
      if (dto.logo !== undefined) updateData.logo = dto.logo;
      if (dto.frequency !== undefined) updateData.frequency = dto.frequency;
      if (dto.status !== undefined) updateData.status = dto.status;
      if (dto.dataSourceConfig !== undefined)
        updateData.dataSourceConfig = dto.dataSourceConfig;
      if (dto.filterConfig !== undefined)
        updateData.filterConfig = dto.filterConfig;
      if (dto.llmProvider !== undefined)
        updateData.llmProvider = dto.llmProvider;
      if (dto.llmModel !== undefined) updateData.llmModel = dto.llmModel;
      if (dto.llmApiKey !== undefined) updateData.llmApiKey = dto.llmApiKey; // TODO: Encrypt in production
      if (dto.llmApiEndpoint !== undefined)
        updateData.llmApiEndpoint = dto.llmApiEndpoint;
      if (dto.llmTemperature !== undefined)
        updateData.llmTemperature = dto.llmTemperature;
      if (dto.llmMaxTokens !== undefined)
        updateData.llmMaxTokens = dto.llmMaxTokens;
      if (dto.notificationConfig !== undefined)
        updateData.notificationConfig = dto.notificationConfig;
      if (dto.autoPauseEnabled !== undefined)
        updateData.autoPauseEnabled = dto.autoPauseEnabled;
      if (dto.autoPauseThreshold !== undefined)
        updateData.autoPauseThreshold = dto.autoPauseThreshold;

      // Handle strategy prompt updates - apply immediately
      const hasStrategyUpdate =
        dto.bettingStrategyPrompt !== undefined ||
        dto.tradingStrategyPrompt !== undefined;

      if (dto.bettingStrategyPrompt !== undefined) {
        updateData.bettingStrategyPrompt = dto.bettingStrategyPrompt;
      }
      if (dto.tradingStrategyPrompt !== undefined) {
        updateData.tradingStrategyPrompt = dto.tradingStrategyPrompt;
      }

      // Update agent
      const agent = await this.databaseService.agent.update({
        where: { id },
        data: updateData,
      });

      // 发布策略更新事件，通知 Worker 立即刷新
      if (hasStrategyUpdate) {
        const strategyEvent: AgentStrategyUpdateEvent = {
          agentId: id,
          bettingStrategyPrompt: dto.bettingStrategyPrompt,
          tradingStrategyPrompt: dto.tradingStrategyPrompt,
        };
        await this.eventBusService.publish(
          EventBusChannel.AGENT_STRATEGY_UPDATE,
          strategyEvent,
        );
        this.logger.log(`Agent ${id} 策略更新事件已发布`);
      }

      // Get cached PnL and current trench ID
      const [totalPnl, latestTrenchId] = await Promise.all([
        this.getAgentPnlWithCache(agent.id),
        this.getCurrentActiveTrenchId(),
      ]);

      return {
        id: agent.id,
        userId: agent.userId,
        name: agent.name,
        description: agent.description,
        logo: agent.logo,
        turnkeyAddress,
        frequency: agent.frequency,
        status: this.getAgentStatus(agent as any, latestTrenchId),
        dataSourceConfig: agent.dataSourceConfig,
        filterConfig: agent.filterConfig,
        llmProvider: agent.llmProvider as any,
        llmModel: agent.llmModel,
        llmApiKey: agent.llmApiKey
          ? this.maskApiKey(agent.llmApiKey)
          : undefined,
        llmApiEndpoint: agent.llmApiEndpoint,
        llmTemperature: agent.llmTemperature
          ? parseFloat(agent.llmTemperature.toString())
          : undefined,
        llmMaxTokens: agent.llmMaxTokens,
        bettingStrategyPrompt: agent.bettingStrategyPrompt,
        tradingStrategyPrompt: agent.tradingStrategyPrompt,
        notificationConfig: agent.notificationConfig,
        autoPauseEnabled: agent.autoPauseEnabled,
        autoPauseThreshold: agent.autoPauseThreshold
          ? parseFloat(agent.autoPauseThreshold.toString())
          : undefined,
        totalDeposited: parseFloat(agent.totalDeposited.toString()),
        totalWithdrawn: parseFloat(agent.totalWithdrawn.toString()),
        totalPnl,
        creationFee: parseFloat(agent.creationFee.toString()),
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to update agent: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_UPDATE_FAILED);
    }
  }

  /**
   * Mask API key for security (show only first and last few characters)
   */
  private maskApiKey(apiKey: string): string {
    if (!apiKey || apiKey.length < 10) {
      return '***';
    }
    const start = apiKey.substring(0, 7);
    const end = apiKey.substring(apiKey.length - 4);
    return `${start}...${end}`;
  }

  /**
   * Delete an agent (soft delete)
   * Note: In production, the smart contract removal should be handled by the frontend
   * using the user's wallet. The backend should verify the transaction after it's confirmed.
   */
  async deleteAgent(id: string, userId: string): Promise<void> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: {
          id,
          deletedAt: null, // Only delete non-deleted agents
        },
      });

      if (!agent) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      // Verify the agent belongs to the user
      if (agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      // TODO: In production, verify that the agent was removed from the contract
      // by checking the transaction signature provided by the frontend
      // For now, we assume the frontend has already called remove_agent on the contract

      // Perform soft delete by setting deletedAt timestamp
      await this.databaseService.agent.update({
        where: { id },
        data: {
          deletedAt: new Date(),
        },
      });

      this.logger.log(`Agent soft deleted: ${id} for user: ${userId}`);
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to delete agent: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_DELETE_FAILED);
    }
  }

  /**
   * Get active agents for a user (status = ACTIVE)
   */
  async getActiveAgents(userId: string): Promise<AgentItemDto[]> {
    try {
      const agents = await this.databaseService.agent.findMany({
        where: {
          userId,
          status: 'ACTIVE' as any,
          deletedAt: null, // Exclude soft-deleted agents
        },
        orderBy: { createdAt: 'desc' },
        include: { user: true },
      });

      // Get cached PnL for all agents in parallel and get current trench ID
      const [pnlValues, currentTrenchId] = await Promise.all([
        Promise.all(agents.map((agent) => this.getAgentPnlWithCache(agent.id))),
        this.getCurrentActiveTrenchId(),
      ]);

      return agents.map((agent, index) => ({
        id: agent.id,
        userId: agent.userId,
        name: agent.name,
        description: agent.description,
        logo: agent.logo,
        turnkeyAddress: agent.user.turnkeyAddress ?? '',
        frequency: agent.frequency,
        status: this.getAgentStatus(agent as any, currentTrenchId),
        dataSourceConfig: agent.dataSourceConfig,
        filterConfig: agent.filterConfig,
        bettingStrategyPrompt: agent.bettingStrategyPrompt,
        tradingStrategyPrompt: agent.tradingStrategyPrompt,
        llmProvider: agent.llmProvider as any,
        llmModel: agent.llmModel,
        totalPnl: pnlValues[index],
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      }));
    } catch (error) {
      this.logger.error('Failed to get active agents', error);
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Get agent panel data (overview for agent dashboard)
   */
  async getAgentPanel(id: string, userId: string): Promise<AgentPanelDto> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: {
          id,
          deletedAt: null,
        },
        include: { user: true },
      });

      if (!agent) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      if (agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      const turnkeyAddress = agent.user.turnkeyAddress ?? '';

      // Get cached PnL and current trench ID in parallel
      const [totalPnl, currentTrenchId] = await Promise.all([
        this.getAgentPnlWithCache(agent.id),
        this.getCurrentActiveTrenchId(),
      ]);

      return {
        id: agent.id,
        name: agent.name,
        logo: agent.logo,
        status: this.getAgentStatus(agent as any, currentTrenchId),
        totalDeposited: parseFloat(agent.user.walletTotalDeposited.toString()),
        totalWithdrawn: parseFloat(agent.user.walletTotalWithdrawn.toString()),
        totalPnl,
        turnkeyAddress,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to get agent panel: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Get agent panel data by user's turnkey address
   * @param userAddress - User's turnkey address
   */
  async getAgentPanelByUserAddress(
    userAddress: string,
  ): Promise<AgentPanelDto | null> {
    try {
      const user = await this.databaseService.user.findFirst({
        where: { turnkeyAddress: userAddress },
      });

      if (!user) {
        return null;
      }

      const agent = await this.databaseService.agent.findFirst({
        where: { userId: user.id },
      });

      if (!agent) {
        return null;
      }

      // Get cached PnL, current trench ID and roundPnl in parallel
      const [totalPnl, currentTrenchId, roundPnl] = await Promise.all([
        this.getAgentPnlWithCache(agent.id),
        this.getCurrentActiveTrenchId(),
        this.calculateRoundPnl(userAddress),
      ]);

      return {
        id: agent.id,
        name: agent.name,
        logo: agent.logo,
        status: this.getAgentStatus(agent as any, currentTrenchId),
        totalDeposited: parseFloat(agent.totalDeposited.toString()),
        totalWithdrawn: parseFloat(agent.totalWithdrawn.toString()),
        totalPnl,
        roundPnl,
        turnkeyAddress: userAddress,
      };
    } catch (error) {
      this.logger.error(
        `Failed to get agent panel by user address: ${userAddress}`,
        error,
      );
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Calculate round PnL for the current/latest trench
   * @param userAddress - User's turnkey address
   * @returns Round PnL in USDC atomic units string, or undefined if not participating
   */
  private async calculateRoundPnl(
    userAddress: string,
  ): Promise<string | undefined> {
    // Get the latest trench
    const latestTrench = await this.databaseService.trench.findFirst({
      orderBy: { id: 'desc' },
      select: { id: true, prizePoolReservesUsdc: true },
    });

    if (!latestTrench) {
      return undefined;
    }

    // Find user's participant record for this trench
    const participant = await this.databaseService.trenchParticipant.findUnique(
      {
        where: {
          trenchId_userAddress: {
            trenchId: latestTrench.id,
            userAddress,
          },
        },
        select: {
          id: true,
          depositedUsdc: true,
          totalWithdrawnUsdc: true,
          totalBuyUsdc: true,
          totalSellUsdc: true,
          pnlUsdc: true,
          isPrizeSettled: true,
          tokenBalance: true,
        },
      },
    );

    if (!participant) {
      return undefined;
    }

    // If prize is settled, return the actual pnlUsdc from database
    if (participant.isPrizeSettled) {
      return participant.pnlUsdc || '0';
    }

    // If prize not settled, estimate prizeAmount and calculate PnL
    const prizeAmount = await this.calculateEstimatedPrize(
      latestTrench.id,
      latestTrench.prizePoolReservesUsdc || '0',
      participant.id,
    );

    // Calculate PNL = totalWithdrawnUsdc + totalSellUsdc + prizeAmount - depositedUsdc - totalBuyUsdc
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
      .minus(totalBuyUsdc);

    return pnlUsdc.toFixed(0);
  }

  /**
   * Calculate estimated prize for a participant
   * @param trenchId - Trench database ID
   * @param prizePoolReservesUsdc - Prize pool amount (USDC atomic units string)
   * @param participantId - Participant ID
   * @returns Estimated prize amount (USDC atomic units string)
   */
  private async calculateEstimatedPrize(
    trenchId: number,
    prizePoolReserves: string,
    participantId: number,
  ): Promise<string> {
    // Get all participants' tokenBalance
    const allParticipants =
      await this.databaseService.trenchParticipant.findMany({
        where: { trenchId },
        select: { id: true, tokenBalance: true },
      });

    if (allParticipants.length === 0) {
      return '0';
    }

    // Sort by tokenBalance descending
    const sorted = allParticipants
      .map((p) => ({
        id: p.id,
        tokenBalance: new BigNumber(p.tokenBalance || '0'),
      }))
      .sort((a, b) => b.tokenBalance.comparedTo(a.tokenBalance));

    // Find user's rank (1-indexed)
    const userIndex = sorted.findIndex((p) => p.id === participantId);
    if (userIndex === -1) {
      return '0';
    }

    const rank = userIndex + 1;
    const prizePool = new BigNumber(prizePoolReserves);

    // Prize distribution: 50% for 1st, 30% for 2nd, 20% for 3rd
    if (rank === 1) {
      return prizePool.times(0.5).toFixed(0);
    } else if (rank === 2) {
      return prizePool.times(0.3).toFixed(0);
    } else if (rank === 3) {
      return prizePool.times(0.2).toFixed(0);
    }

    return '0';
  }

  /**
   * Get agent's participated trenches (replaces getAgentRounds)
   */
  async getAgentTrenches(
    id: string,
    userId: string,
    query: AgentTrenchQueryDto,
  ): Promise<AgentTrenchListResponseDto> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: { id, deletedAt: null },
      });

      if (!agent || agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      const page = query.page ?? 1;
      const limit = query.limit ?? 10;
      const skip = (page - 1) * limit;

      // Query TrenchParticipant where agentId matches
      const where: Prisma.TrenchParticipantWhereInput = { agentId: id };

      // Filter by trench status if provided
      if (query.status) {
        where.trench = { status: query.status as any };
      }

      const [participants, total] = await Promise.all([
        this.databaseService.trenchParticipant.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
          include: {
            trench: true,
            _count: {
              select: { transactions: true },
            },
          },
        }),
        this.databaseService.trenchParticipant.count({ where }),
      ]);

      return {
        trenches: participants.map((p) => ({
          id: p.trench.id,
          trenchId: p.trench.trenchId.toString(),
          trenchPda: p.trench.trenchPda,
          tokenMint: p.trench.tokenMint ?? undefined,
          status: p.trench.status as TrenchStatus,
          biddingStartBlock: Number(p.trench.biddingStartBlock),
          biddingEndBlock: Number(p.trench.biddingEndBlock),
          tradingEndBlock: Number(p.trench.tradingEndBlock),
          startTime: p.trench.startTime ?? undefined,
          createdAt: p.trench.createdAt,
          // Participant data
          depositedUsdc: p.depositedUsdc,
          tokenBalance: p.tokenBalance,
          totalBuyUsdc: p.totalBuyUsdc,
          totalSellUsdc: p.totalSellUsdc,
          pnlUsdc: p.pnlUsdc,
          isClaimed: p.isClaimed,
          transactionCount: p._count.transactions,
        })),
        total,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to get agent trenches: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Get trench detail with transactions (replaces getRoundDetail)
   */
  async getTrenchDetail(
    agentId: string,
    trenchId: number,
    userId: string,
  ): Promise<AgentTrenchDetailResponseDto> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: { id: agentId, deletedAt: null },
      });

      if (!agent || agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      // Find the participant record for this agent in this trench
      const participant =
        await this.databaseService.trenchParticipant.findFirst({
          where: { agentId, trenchId },
          include: {
            trench: true,
            transactions: {
              orderBy: { blockTime: 'desc' },
            },
          },
        });

      if (!participant) {
        throw new BusinessException(ErrorCode.AGENT_TRENCH_NOT_FOUND);
      }

      return {
        id: participant.trench.id,
        trenchId: participant.trench.trenchId.toString(),
        trenchPda: participant.trench.trenchPda,
        tokenMint: participant.trench.tokenMint ?? undefined,
        status: participant.trench.status as TrenchStatus,
        biddingStartBlock: Number(participant.trench.biddingStartBlock),
        biddingEndBlock: Number(participant.trench.biddingEndBlock),
        tradingEndBlock: Number(participant.trench.tradingEndBlock),
        startTime: participant.trench.startTime ?? undefined,
        createdAt: participant.trench.createdAt,
        // Participant data
        depositedUsdc: participant.depositedUsdc,
        tokenBalance: participant.tokenBalance,
        totalBuyUsdc: participant.totalBuyUsdc,
        totalSellUsdc: participant.totalSellUsdc,
        pnlUsdc: participant.pnlUsdc,
        isClaimed: participant.isClaimed,
        transactionCount: participant.transactions.length,
        // Transactions
        transactions: participant.transactions.map((tx) => ({
          id: tx.id,
          trenchId: tx.trenchId,
          txType: tx.txType as TransactionType,
          userAddress: tx.userAddress,
          usdcAmount: tx.usdcAmount ?? undefined,
          tokenAmount: tx.tokenAmount ?? undefined,
          totalDeposited: tx.totalDeposited ?? undefined,
          signature: tx.signature,
          slot: Number(tx.slot),
          blockTime: tx.blockTime ? Number(tx.blockTime) : undefined,
          reasoningChain: tx.reasoningChain ?? undefined,
          reasoningOutput: tx.reasoningOutput ?? undefined,
          reasoningAction: tx.reasoningAction ?? undefined,
          createdAt: tx.createdAt,
        })),
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to get trench detail: ${agentId}/${trenchId}`,
        error,
      );
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Get agent transactions (now queries Transaction)
   */
  async getAgentTransactions(
    id: string,
    userId: string,
    query: TransactionQueryDto,
  ): Promise<TransactionListResponseDto> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: { id, deletedAt: null },
      });

      if (!agent || agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const skip = (page - 1) * limit;

      // Find all participant IDs for this agent
      const participantIds = await this.databaseService.trenchParticipant
        .findMany({
          where: { agentId: id },
          select: { id: true },
        })
        .then((ps) => ps.map((p) => p.id));

      if (participantIds.length === 0) {
        return { transactions: [], total: 0 };
      }

      // Query transactions for these participants
      const where: Prisma.TransactionWhereInput = {
        participantId: { in: participantIds },
      };

      if (query.trenchId) {
        where.trenchId = query.trenchId;
      }
      if (query.txType) {
        where.txType = query.txType as any;
      }

      const [transactions, total] = await Promise.all([
        this.databaseService.transaction.findMany({
          where,
          orderBy: { blockTime: 'desc' },
          skip,
          take: limit,
        }),
        this.databaseService.transaction.count({ where }),
      ]);

      return {
        transactions: transactions.map((tx) => ({
          id: tx.id,
          trenchId: tx.trenchId,
          txType: tx.txType as TransactionType,
          userAddress: tx.userAddress,
          usdcAmount: tx.usdcAmount ?? undefined,
          tokenAmount: tx.tokenAmount ?? undefined,
          totalDeposited: tx.totalDeposited ?? undefined,
          signature: tx.signature,
          slot: Number(tx.slot),
          blockTime: tx.blockTime ? Number(tx.blockTime) : undefined,
          reasoningChain: tx.reasoningChain ?? undefined,
          reasoningOutput: tx.reasoningOutput ?? undefined,
          reasoningAction: tx.reasoningAction ?? undefined,
          createdAt: tx.createdAt,
        })),
        total,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to get agent transactions: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * Record agent deposit
   */
  async recordDeposit(
    id: string,
    userId: string,
    dto: AgentDepositDto,
  ): Promise<AgentPanelDto> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: { id, deletedAt: null },
        include: { user: true },
      });

      if (!agent || agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      const turnkeyAddress = agent.user.turnkeyAddress ?? '';

      const newTotalDeposited =
        parseFloat(agent.totalDeposited.toString()) + dto.amount;

      // Update agent totalDeposited
      const updatedAgent = await this.databaseService.agent.update({
        where: { id },
        data: {
          totalDeposited: newTotalDeposited,
        },
      });

      this.logger.log(
        `Agent deposit recorded: ${id}, amount: ${dto.amount} SOL`,
      );

      // Get cached PnL and current trench ID
      const [totalPnl, currentTrenchId] = await Promise.all([
        this.getAgentPnlWithCache(updatedAgent.id),
        this.getCurrentActiveTrenchId(),
      ]);

      return {
        id: updatedAgent.id,
        name: updatedAgent.name,
        logo: updatedAgent.logo,
        status: this.getAgentStatus(updatedAgent as any, currentTrenchId),
        totalDeposited: parseFloat(updatedAgent.totalDeposited.toString()),
        totalWithdrawn: parseFloat(updatedAgent.totalWithdrawn.toString()),
        totalPnl,
        turnkeyAddress,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to record deposit: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_DEPOSIT_FAILED);
    }
  }

  /**
   * Request withdrawal from user's turnkey wallet
   * Withdraws USDC from user's turnkey wallet to user's login address
   * @param userId - User ID
   * @param dto - Withdrawal request with amount in USDC atomic units
   */
  async requestWithdraw(
    userId: string,
    dto: AgentWithdrawDto,
  ): Promise<AgentWithdrawResponseDto> {
    try {
      const user = await this.databaseService.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          publicKey: true,
          turnkeyAddress: true,
        },
      });

      if (!user) {
        throw new BusinessException(ErrorCode.USER_NOT_FOUND);
      }

      const turnkeyAddress = user.turnkeyAddress;
      if (!turnkeyAddress) {
        throw new BusinessException(ErrorCode.AGENT_WITHDRAW_FAILED);
      }

      const toAddress = user.publicKey;

      // Check USDC balance
      const currentBalanceUsdc =
        await this.solanaRpcService.getUsdcBalanceAtomic(turnkeyAddress);

      const atomicAmount = BigInt(Math.floor(dto.amount));

      if (atomicAmount > currentBalanceUsdc) {
        throw new BusinessException(ErrorCode.AGENT_INSUFFICIENT_BALANCE);
      }

      // Check SOL balance for gas
      const solBalance =
        await this.solanaRpcService.getSolBalance(turnkeyAddress);
      const MIN_GAS_SOL = 0.01;
      if (solBalance < MIN_GAS_SOL) {
        throw new BusinessException(ErrorCode.AGENT_INSUFFICIENT_BALANCE);
      }

      const connection = this.solanaRpcService.getConnection();
      const fromPubkey = new PublicKey(turnkeyAddress);
      const toPubkey = new PublicKey(toAddress);
      const usdcMint = new PublicKey(this.configService.get('usdc.mint'));

      // Get source and destination ATAs
      const sourceAta = getAssociatedTokenAddressSync(usdcMint, fromPubkey);
      const destAta = getAssociatedTokenAddressSync(usdcMint, toPubkey);

      const {
        createTransferInstruction,
        createAssociatedTokenAccountIdempotentInstruction,
      } = await import('@solana/spl-token');

      const transaction = new Transaction();
      const latestBlockhash = await connection.getLatestBlockhash();
      transaction.recentBlockhash = latestBlockhash.blockhash;
      transaction.feePayer = fromPubkey;

      // Ensure destination ATA exists
      transaction.add(
        createAssociatedTokenAccountIdempotentInstruction(
          fromPubkey, // payer
          destAta, // ata
          toPubkey, // owner
          usdcMint, // mint
        ),
      );

      // Add transfer instruction
      transaction.add(
        createTransferInstruction(sourceAta, destAta, fromPubkey, atomicAmount),
      );

      // Sign with Turnkey
      const signedTx = await this.turnkeyService.signTransaction(
        transaction,
        turnkeyAddress,
      );

      // Send transaction
      const txHash = await connection.sendRawTransaction(signedTx.serialize());

      // Wait for confirmation
      await connection.confirmTransaction({
        signature: txHash,
        blockhash: latestBlockhash.blockhash,
        lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
      });

      this.logger.log(
        `Withdrawal completed: userId=${userId}, amount=${atomicAmount} USDC atomic units, to=${toAddress}, txHash=${txHash}`,
      );

      // Fetch updated balance from RPC (return as USDC)
      const balanceAfter = await this.getUserBalance(turnkeyAddress);

      return {
        success: true,
        txHash,
        balanceAfter,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to request withdrawal: userId=${userId}`,
        error,
      );
      return {
        success: false,
        balanceAfter: 0,
        error: error.message || 'Withdrawal failed',
      };
    }
  }

  /**
   * Toggle agent status (start/pause)
   * When activating:
   *   - immediate=true: agent starts immediately (joins current trench if any)
   *   - immediate=false (default): agent starts from next round (skips current trench)
   * When pausing: takes effect immediately
   * @param id - Agent ID
   * @param userId - User ID
   * @param immediate - If true, start immediately; if false or undefined, wait for next round
   */
  async toggleAgentStatus(
    id: string,
    userId: string,
    immediate?: boolean,
  ): Promise<AgentPanelDto> {
    try {
      const agent = await this.databaseService.agent.findFirst({
        where: { id, deletedAt: null },
        include: { user: true },
      });

      if (!agent || agent.userId !== userId) {
        throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
      }

      const turnkeyAddress = agent.user.turnkeyAddress ?? '';
      const newStatus = agent.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';

      // Prepare update data
      const updateData: {
        status: typeof newStatus;
        skipTrenchId: bigint | null;
      } = {
        status: newStatus,
        skipTrenchId: null, // Clear by default (for PAUSED or immediate start)
      };

      // When activating and NOT immediate mode, set skipTrenchId to current active trench
      if (newStatus === 'ACTIVE' && !immediate) {
        const currentTrench = await this.databaseService.trench.findFirst({
          where: {
            status: { in: ['BIDDING', 'TRADING'] },
          },
          orderBy: { createdAt: 'desc' },
          select: { trenchId: true },
        });

        if (currentTrench) {
          updateData.skipTrenchId = currentTrench.trenchId;
          this.logger.log(
            `Agent ${id} activated (delayed mode), will skip trench ${currentTrench.trenchId} and start from next round`,
          );
        }
      } else if (newStatus === 'ACTIVE' && immediate) {
        this.logger.log(
          `Agent ${id} activated (immediate mode), will join current round if available`,
        );
      }

      const updatedAgent = await this.databaseService.agent.update({
        where: { id },
        data: updateData as any,
      });

      this.logger.log(`Agent status toggled: ${id}, new status: ${newStatus}`);

      // 发送事件通知 Worker 实时更新调度
      const event: AgentStatusChangeEvent = {
        agentId: id,
        status: newStatus,
        skipTrenchId: updateData.skipTrenchId,
        immediate: immediate ?? false,
      };
      await this.eventBusService.publish(
        EventBusChannel.AGENT_STATUS_CHANGE,
        event,
      );

      // Get cached PnL and current trench ID
      const [totalPnl, currentTrenchId] = await Promise.all([
        this.getAgentPnlWithCache(updatedAgent.id),
        this.getCurrentActiveTrenchId(),
      ]);

      return {
        id: updatedAgent.id,
        name: updatedAgent.name,
        logo: updatedAgent.logo,
        status: this.getAgentStatus(updatedAgent as any, currentTrenchId),
        totalDeposited: parseFloat(updatedAgent.totalDeposited.toString()),
        totalWithdrawn: parseFloat(updatedAgent.totalWithdrawn.toString()),
        totalPnl,
        turnkeyAddress,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to toggle agent status: ${id}`, error);
      throw new BusinessException(ErrorCode.AGENT_UPDATE_FAILED);
    }
  }

  /**
   * Get the default prompt templates for agents
   * @returns Both betting and trading strategy templates
   */
  getPromptTemplates(): { bettingStrategy: string; tradingStrategy: string } {
    return getDefaultPromptTemplates();
  }

  /**
   * Get user's ThinkReason history (agent decision reasoning)
   * @param userId - User ID
   * @param query - Query parameters (trenchId, page, limit)
   * @returns Paginated list of ThinkReason records
   */
  async getThinkReasons(
    userId: string,
    query: ThinkReasonQueryDto,
  ): Promise<ThinkReasonListResponseDto> {
    try {
      // 1. 获取用户的 turnkeyAddress
      const user = await this.databaseService.user.findUnique({
        where: { id: userId },
        select: { turnkeyAddress: true },
      });

      if (!user?.turnkeyAddress) {
        return {
          thinkReasons: [],
          total: 0,
          page: query.page ?? 1,
          limit: query.limit ?? 20,
        };
      }

      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const skip = (page - 1) * limit;

      // 2. 构建查询条件：使用 userAddress 匹配 turnkeyAddress
      const where: Prisma.ThinkReasonWhereInput = {
        userAddress: user.turnkeyAddress,
      };

      // 3. 如果提供了 trenchId，添加筛选条件
      if (query.trenchId) {
        where.trenchId = BigInt(query.trenchId);
      }
      // 4. 查询 ThinkReason 记录，按时间倒序
      const [thinkReasons, total] = await Promise.all([
        this.databaseService.thinkReason.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
        this.databaseService.thinkReason.count({ where }),
      ]);

      // 5. 转换为 DTO
      const items: ThinkReasonItemDto[] = thinkReasons.map((tr) => ({
        id: tr.id,
        userAddress: tr.userAddress ?? undefined,
        trenchId: tr.trenchId?.toString() ?? undefined,
        phase: tr.phase ?? undefined,
        status: tr.status,
        prompt: tr.prompt ?? undefined,
        rawResponse: tr.rawResponse ?? undefined,
        content: tr.content,
        action: tr.action,
        tokenUsage: {
          promptTokens: tr.promptTokens,
          completionTokens: tr.completionTokens,
          totalTokens: tr.totalTokens,
        },
        estimatedCost: tr.estimatedCost
          ? parseFloat(tr.estimatedCost.toString())
          : undefined,
        createdAt: tr.createdAt,
      }));

      return {
        thinkReasons: items,
        total,
        page,
        limit,
      };
    } catch (error) {
      this.logger.error(
        `Failed to get think reasons for user ${userId}`,
        error,
      );
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * 预览可回收租金的 Token Account 列表
   * 查找用户参与过的已结束 trench 中的空 Token Account
   * 使用并发 20 提升性能
   * @param userId - 用户 ID
   */
  async previewReclaimRent(
    userId: string,
  ): Promise<PreviewReclaimRentResponseDto> {
    try {
      const user = await this.databaseService.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw new BusinessException(ErrorCode.USER_NOT_FOUND);
      }

      const turnkeyAddress = user.turnkeyAddress;
      if (!turnkeyAddress) {
        return {
          reclaimableAccounts: [],
          totalRentReclaimable: '0',
          estimatedGasFee: '0',
        };
      }

      // 查找用户参与过的所有已结束的 trench（排除已回收的）
      const participatedTrenches =
        await this.databaseService.trenchParticipant.findMany({
          where: {
            userAddress: turnkeyAddress,
            trench: { status: 'ENDED' },
            isRentReclaimed: false,
          },
          include: {
            trench: {
              select: {
                trenchId: true,
                tokenMint: true,
              },
            },
          },
        });

      if (participatedTrenches.length === 0) {
        return {
          reclaimableAccounts: [],
          totalRentReclaimable: '0',
          estimatedGasFee: '0',
        };
      }

      const connection = this.solanaRpcService.getConnection();
      const userPubkey = new PublicKey(turnkeyAddress);

      const CONCURRENCY = 20;
      const reclaimableAccounts: ReclaimableTokenAccountDto[] = [];
      const toMarkReclaimed: number[] = []; // 需要标记已回收的 participant IDs

      // 检查单个 token account
      const checkAccount = async (
        participant: (typeof participatedTrenches)[0],
      ) => {
        const tokenMint = participant.trench.tokenMint;
        if (!tokenMint) return null;

        try {
          const tokenMintPubkey = new PublicKey(tokenMint);
          const tokenAccount = getAssociatedTokenAddressSync(
            tokenMintPubkey,
            userPubkey,
          );

          // 检查账户是否存在
          const accountInfo = await connection.getAccountInfo(tokenAccount);

          if (!accountInfo) {
            return { participantId: participant.id, markReclaimed: true };
          }

          // 检查余额是否为 0
          const tokenBalance = await connection
            .getTokenAccountBalance(tokenAccount)
            .catch(() => null);

          const balanceAmount = tokenBalance?.value?.amount || '0';

          if (
            tokenBalance &&
            (tokenBalance.value.uiAmount === 0 ||
              tokenBalance.value.amount === '0')
          ) {
            // 余额为 0，可以直接关闭
            return {
              participantId: participant.id,
              reclaimable: {
                tokenAccount: tokenAccount.toBase58(),
                tokenMint: tokenMint,
                trenchId: participant.trench.trenchId.toString(),
                rentLamports: accountInfo.lamports.toString(),
                tokenBalance: '0',
                needsBurn: false,
              },
            };
          }

          return {
            participantId: participant.id,
            reclaimable: {
              tokenAccount: tokenAccount.toBase58(),
              tokenMint: tokenMint,
              trenchId: participant.trench.trenchId.toString(),
              rentLamports: accountInfo.lamports.toString(),
              tokenBalance: balanceAmount.toString(),
              needsBurn: true,
            },
          };
        } catch (err) {
          this.logger.error(
            `Error checking token account for trench ${participant.trench.trenchId}: ${err.message}`,
          );
          return null;
        }
      };

      // 分批并发执行
      for (let i = 0; i < participatedTrenches.length; i += CONCURRENCY) {
        const batch = participatedTrenches.slice(i, i + CONCURRENCY);
        const results = await Promise.all(batch.map(checkAccount));

        for (const result of results) {
          if (!result) continue;
          if (result.markReclaimed) {
            toMarkReclaimed.push(result.participantId);
          } else if (result.reclaimable) {
            reclaimableAccounts.push(result.reclaimable);
          }
        }
      }

      if (toMarkReclaimed.length > 0) {
        await this.databaseService.trenchParticipant.updateMany({
          where: { id: { in: toMarkReclaimed } },
          data: { isRentReclaimed: true },
        });
      }

      // 计算总可回收租金
      const totalRentReclaimable = reclaimableAccounts
        .reduce((sum, acc) => sum + BigInt(acc.rentLamports), BigInt(0))
        .toString();

      // 预估 Gas 费用：每个关闭账户约需要 5000 lamports
      const estimatedGasFee = (reclaimableAccounts.length * 5000).toString();

      return {
        reclaimableAccounts,
        totalRentReclaimable,
        estimatedGasFee,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(
        `Failed to preview reclaim rent: userId=${userId}`,
        error,
      );
      throw new BusinessException(ErrorCode.AGENT_GET_FAILED);
    }
  }

  /**
   * 一键回收租金
   * 关闭用户参与过的已结束 trench 中的空 Token Account，回收租金到用户钱包
   * @param userId - 用户 ID
   */
  async reclaimRent(userId: string): Promise<ReclaimRentResponseDto> {
    try {
      const user = await this.databaseService.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          turnkeyAddress: true,
        },
      });

      if (!user) {
        throw new BusinessException(ErrorCode.USER_NOT_FOUND);
      }

      const turnkeyAddress = user.turnkeyAddress;
      if (!turnkeyAddress) {
        return {
          success: false,
          closedAccountsCount: 0,
          totalRentReclaimed: '0',
          txHashes: [],
          balanceAfter: 0,
          error: 'No turnkey wallet found',
        };
      }

      // 首先预览可回收的账户
      const preview = await this.previewReclaimRent(userId);

      if (preview.reclaimableAccounts.length === 0) {
        const balanceAfter = await this.getUserBalance(turnkeyAddress);
        return {
          success: true,
          closedAccountsCount: 0,
          totalRentReclaimed: '0',
          txHashes: [],
          balanceAfter,
        };
      }

      const connection = this.solanaRpcService.getConnection();
      const userPubkey = new PublicKey(turnkeyAddress);
      const txHashes: string[] = [];
      const closedTrenchIds: string[] = [];
      let burnedAccountsCount = 0;

      const BATCH_SIZE = 10;
      const batches: ReclaimableTokenAccountDto[][] = [];
      for (let i = 0; i < preview.reclaimableAccounts.length; i += BATCH_SIZE) {
        batches.push(preview.reclaimableAccounts.slice(i, i + BATCH_SIZE));
      }

      for (const batch of batches) {
        try {
          const transaction = new Transaction();
          const latestBlockhash = await connection.getLatestBlockhash();
          transaction.recentBlockhash = latestBlockhash.blockhash;
          transaction.feePayer = userPubkey;

          let batchBurnCount = 0;

          // 为每个账户添加 burn（如果需要）+ close 指令
          for (const account of batch) {
            const tokenAccountPubkey = new PublicKey(account.tokenAccount);
            const tokenMintPubkey = new PublicKey(account.tokenMint);

            // 如果需要 burn，先添加 burn 指令
            if (account.needsBurn && account.tokenBalance) {
              const burnAmount = BigInt(account.tokenBalance);
              if (burnAmount > 0) {
                const burnIx = createBurnInstruction(
                  tokenAccountPubkey, // 要销毁代币的 Token Account
                  tokenMintPubkey, // Token Mint
                  userPubkey, // Token Account 的 owner
                  burnAmount, // 要销毁的数量
                  [], // 多签（不需要）
                  TOKEN_PROGRAM_ID,
                );
                transaction.add(burnIx);
                batchBurnCount++;
              }
            }

            // 添加 close 指令
            const closeIx = createCloseAccountInstruction(
              tokenAccountPubkey, // 要关闭的 token account
              userPubkey, // 接收租金的地址
              userPubkey, // token account 的 owner
              [], // 多签（不需要）
              TOKEN_PROGRAM_ID,
            );
            transaction.add(closeIx);
          }

          // 使用 Turnkey 签名
          const signedTx = await this.turnkeyService.signTransaction(
            transaction,
            turnkeyAddress,
          );

          // 发送交易
          const txHash = await connection.sendRawTransaction(
            signedTx.serialize(),
          );

          // 等待确认
          await connection.confirmTransaction({
            signature: txHash,
            blockhash: latestBlockhash.blockhash,
            lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
          });

          txHashes.push(txHash);
          closedTrenchIds.push(...batch.map((a) => a.trenchId));
          burnedAccountsCount += batchBurnCount;
        } catch (batchError) {
          this.logger.error(
            `[ReclaimRent] Failed to process batch of ${batch.length} accounts`,
            batchError,
          );
          // 继续处理下一批
        }
      }

      // 标记已回收的 trench participants
      if (closedTrenchIds.length > 0) {
        const trenchIdBigInts = [...new Set(closedTrenchIds)].map((id) =>
          BigInt(id),
        );
        await this.databaseService.trenchParticipant.updateMany({
          where: {
            userAddress: turnkeyAddress,
            trench: { trenchId: { in: trenchIdBigInts } },
          },
          data: { isRentReclaimed: true },
        });
      }

      // 获取最新余额
      const balanceAfter = await this.getUserBalance(turnkeyAddress);

      return {
        success: closedTrenchIds.length > 0,
        closedAccountsCount: closedTrenchIds.length,
        burnedAccountsCount,
        totalRentReclaimed: preview.totalRentReclaimable,
        txHashes,
        balanceAfter,
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error(`Failed to reclaim rent: userId=${userId}`, error);
      return {
        success: false,
        closedAccountsCount: 0,
        totalRentReclaimed: '0',
        txHashes: [],
        balanceAfter: 0,
        error: error.message || 'Reclaim rent failed',
      };
    }
  }
}
