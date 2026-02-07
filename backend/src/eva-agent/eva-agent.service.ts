import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from '@solana/web3.js';
import BigNumber from 'bignumber.js';

import { AppConfig } from '../config';
import Accounts from '../const/accounts/accounts';
import { DatabaseService } from '../database/database.service';
import { EvaProgramService } from '../eva-program/eva-program.service';
import { EvaArenaSDK, getProgramId } from '../eva-program/sdk';
import { IDL } from '../eva-program/sdk/IDL';
import { MetricsAggregatorService } from '../metrics/metrics-aggregator.service';
import {
  AgentStatusChangeEvent,
  AgentStrategyUpdateEvent,
  AgentThinkReasonEvent,
  EventBusChannel,
  EventBusService,
} from '../realtime/event-bus.service';
import { TrenchCacheService } from '../realtime/trench-cache.service';
import { TurnkeyService } from '../turnkey/turnkey.service';
import { BalanceCacheService } from './balance-cache';
import { calculateWalletContext } from './data/walletContext';
import { buildPrompt, formatActionWithAmount } from './engine/promptBuilder';
import { EvaluationService, LLMCallRecord } from './evaluation';
import {
  executeActionWithSigner,
  ThinkReasonInput,
  TransactionSigner,
} from './execution/trader';
import {
  LLMClient,
  LLMClientFactory,
  LLMConfig,
  LLMProvider,
  TokenUsage,
} from './llm';
import { AgentInputPayload, AgentWallet, WalletType } from './types';

// --- ReadOnlyWallet ---
/**
 * 只读钱包类，用于 Turnkey 钱包
 * 实现 Anchor Wallet 接口，但不支持本地签名
 * 签名通过 TurnkeyService 在外部处理
 */
class ReadOnlyWallet implements anchor.Wallet {
  readonly publicKey: PublicKey;
  readonly payer: Keypair;

  constructor(publicKey: PublicKey) {
    this.publicKey = publicKey;
    // 创建一个临时 payer，实际签名会被外部覆盖
    this.payer = Keypair.generate();
  }

  async signTransaction<T extends Transaction | VersionedTransaction>(
    tx: T,
  ): Promise<T> {
    throw new Error(
      'ReadOnlyWallet: signTransaction not supported. Use external signer.',
    );
  }

  async signAllTransactions<T extends Transaction | VersionedTransaction>(
    txs: T[],
  ): Promise<T[]> {
    throw new Error(
      'ReadOnlyWallet: signAllTransactions not supported. Use external signer.',
    );
  }
}

// --- Configuration ---
const RPC_URL = process.env.RPC_URL || 'https://api.devnet.solana.com';
const MIN_INTERVAL_MS = 8 * 1000; // 最小间隔 8 秒
const MAX_INTERVAL_MS = 15 * 1000; // 最大间隔 15 秒

// --- 当前 Trench 数据 ---
interface CurrentTrench {
  id: number;
  trenchId: bigint;
  trenchPda: string;
  status: 'BIDDING' | 'TRADING' | 'ENDED';
  biddingStartBlock: bigint;
  biddingEndBlock: bigint;
  tradingEndBlock: bigint;
  virtualUsdcReserves: string;
  virtualTokenReserves: string;
  realUsdcReserves: string;
  prizePoolReservesUsdc: string;
}

// --- 排行榜数据 ---
interface LeaderboardEntry {
  userAddress: string;
  tokenBalance: string;
  rank: number;
}

// --- 策略情报 ---
interface StrategicIntel {
  price_trend: 'RISING' | 'FALLING' | 'STABLE';
  threat_level: 'HIGH' | 'MEDIUM' | 'LOW';
  cost_to_overtake_top3: number;
  is_profitable_to_snipe: boolean;
}

/**
 * 获取平台内置钱包列表
 */
const getPlatformWallets = (): AgentWallet[] => {
  const walletConfigs = [
    { name: 'User1', key: Accounts.User1 },
    { name: 'User2', key: Accounts.User2 },
    { name: 'User3', key: Accounts.User3 },
    { name: 'User4', key: Accounts.User4 },
    { name: 'User5', key: Accounts.User5 },
    { name: 'User6', key: Accounts.User6 },
    { name: 'User7', key: Accounts.User7 },
    { name: 'User8', key: Accounts.User8 },
    { name: 'User9', key: Accounts.User9 },
    { name: 'User11', key: Accounts.User11 },
    { name: 'User12', key: Accounts.User12 },
    { name: 'User13', key: Accounts.User13 },
    { name: 'User14', key: Accounts.User14 },
    { name: 'User15', key: Accounts.User15 },
    { name: 'User16', key: Accounts.User16 },
    { name: 'User17', key: Accounts.User17 },
    { name: 'User18', key: Accounts.User18 },
    { name: 'User19', key: Accounts.User19 },
    { name: 'User21', key: Accounts.User21 },
    { name: 'User22', key: Accounts.User22 },
  ];

  return walletConfigs.map(({ name, key }) => {
    const keypair = Keypair.fromSecretKey(Uint8Array.from(key));
    return {
      type: WalletType.PLATFORM_BUILTIN,
      name,
      publicKey: keypair.publicKey,
      keypair,
    };
  });
};

/**
 * EVA Agent Worker 服务
 *
 * 负责 AI 交易代理的自动执行逻辑：
 * - 大模型决策（LLM 调用）
 * - 策略思考和分析
 * - 自动交易执行
 *
 * 独立运行在 Worker 进程中，与主 API 服务解耦
 */
@Injectable()
export class EvaAgentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EvaAgentService.name);
  private isRunning: boolean = false;
  private connection: Connection;
  private defaultLlm: LLMClient;
  private defaultLlmProvider: string;

  // 钱包配置
  private platformWallets: AgentWallet[] = [];
  private userAgentWalletsMap: Map<string, AgentWallet> = new Map(); // 用 Map 存储，key 为 agentId，O(1) 查找
  private enabledWalletTypes: string[] = [];
  private userAgentRefreshInterval: number = 60000; // 1m刷新一次
  private userAgentRefreshTimer: NodeJS.Timeout | null = null;

  /**
   * 获取用户 Agent 列表（从 Map 转换为数组）
   */
  private get userAgentWallets(): AgentWallet[] {
    return Array.from(this.userAgentWalletsMap.values());
  }

  // 基于独立定时器的调度器（每个 Agent 独立，到期即执行）
  private agentTimers: Map<string, NodeJS.Timeout> = new Map(); // 每个 Agent 的独立定时器
  private currentExecutions: number = 0; // 当前执行中的数量（仅用于统计）

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly turnkeyService: TurnkeyService,
    private readonly configService: ConfigService<AppConfig>,
    private readonly eventBusService: EventBusService,
    private readonly trenchCacheService: TrenchCacheService,
    private readonly evaluationService: EvaluationService,
    private readonly metricsAggregator: MetricsAggregatorService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly balanceCacheService: BalanceCacheService,
  ) {
    this.connection = new Connection(RPC_URL, 'processed');

    // 读取配置
    const agentAutoConfig = this.configService.get('agentAuto');
    this.enabledWalletTypes = agentAutoConfig?.walletTypes || ['platform'];
    this.userAgentRefreshInterval =
      agentAutoConfig?.userAgentRefreshInterval || 60000;
    this.defaultLlmProvider =
      agentAutoConfig?.defaultLlmProvider || LLMProvider.DEEPSEEK;

    // 创建默认 LLM 客户端
    this.defaultLlm = this.createLlmClient({
      provider: this.defaultLlmProvider,
    });
    this.logger.log(`默认 LLM 提供商: ${this.defaultLlmProvider}`);

    // 加载平台钱包
    if (this.enabledWalletTypes.includes('platform')) {
      this.platformWallets = getPlatformWallets();
    }
  }

  /**
   * 创建 LLM 客户端
   * 根据配置创建对应的 LLM 客户端实例
   */
  private createLlmClient(config: LLMConfig): LLMClient {
    const azureConfig = this.configService.get('azureOpenai');

    // 如果是 Azure OpenAI，注入配置
    if (config.provider === LLMProvider.AZURE_OPENAI) {
      return LLMClientFactory.create({
        ...config,
        apiEndpoint: config.apiEndpoint || azureConfig?.endpoint,
        apiKey: config.apiKey || azureConfig?.apiKey,
        deploymentName: config.deploymentName || azureConfig?.deploymentName,
        apiVersion: config.apiVersion || azureConfig?.apiVersion,
      });
    }

    return LLMClientFactory.create(config);
  }

  /**
   * 获取 Agent 使用的 LLM 客户端
   * 优先使用 Agent 配置，否则使用平台默认配置
   */
  private getLlmForAgent(wallet: AgentWallet): LLMClient {
    // 如果 Agent 有自定义 LLM 配置，使用自定义配置
    // if (wallet.llmConfig?.provider) {
    //   return this.createLlmClient(wallet.llmConfig as LLMConfig);
    // }
    // 否则使用平台默认 LLM
    return this.defaultLlm;
  }

  /**
   * 生成随机间隔时间 (3-10 秒)
   */
  private getRandomInterval(): number {
    return (
      Math.floor(Math.random() * (MAX_INTERVAL_MS - MIN_INTERVAL_MS + 1)) +
      MIN_INTERVAL_MS
    );
  }

  async onModuleInit() {
    this.logger.log('EvaAgentService 初始化中...');
    this.logger.log(`启用的钱包类型: ${this.enabledWalletTypes.join(', ')}`);

    this.isRunning = true;

    // 加载平台钱包
    if (this.enabledWalletTypes.includes('platform')) {
      this.logger.log(
        `平台钱包: ${this.platformWallets.map((w) => w.name).join(', ')}`,
      );
    }

    // 加载用户 Agent 钱包
    if (this.enabledWalletTypes.includes('user')) {
      await this.loadUserAgents();
      this.logger.log(
        `用户 Agent: ${this.userAgentWallets.map((w) => w.name).join(', ') || '无'}`,
      );

      // 定期刷新用户 Agent 列表
      this.startUserAgentRefresh();
    }

    // 注册所有钱包到余额缓存服务（WebSocket 订阅 + 批量初始化）
    await this.registerWalletsToBalanceCache();

    // 启动单一调度器（管理所有 Agent）
    this.startAgentScheduler();

    // 订阅 Agent 状态变更事件（实时响应）
    await this.subscribeAgentStatusEvents();

    // 订阅 Agent 策略更新事件（立即生效）
    await this.subscribeAgentStrategyUpdateEvents();

    // 订阅排行榜更新事件（缓存失效）
    await this.subscribeLeaderboardEvents();

    const totalAgents =
      this.platformWallets.length + this.userAgentWallets.length;
    this.logger.log(
      `调度器已启动，管理 ${totalAgents} 个 Agent (${MIN_INTERVAL_MS / 1000}-${MAX_INTERVAL_MS / 1000} 秒随机间隔，到期即执行)`,
    );
  }

  /**
   * 注册所有钱包到余额缓存服务
   * 初始化 WebSocket 订阅和缓存
   */
  private async registerWalletsToBalanceCache(): Promise<void> {
    const allWallets = [...this.platformWallets, ...this.userAgentWallets];
    const addresses = allWallets.map((w) => w.publicKey.toBase58());

    if (addresses.length > 0) {
      await this.balanceCacheService.registerWallets(addresses);
      this.logger.log(`已注册 ${addresses.length} 个钱包到余额缓存服务`);
    }
  }

  /**
   * 订阅 Agent 状态变更事件
   * 实时响应 Agent 启动/停止，无需等待定时刷新
   */
  private async subscribeAgentStatusEvents(): Promise<void> {
    await this.eventBusService.subscribe(
      EventBusChannel.AGENT_STATUS_CHANGE,
      (event: AgentStatusChangeEvent) => {
        this.handleAgentStatusChange(event);
      },
    );
    this.logger.log('已订阅 Agent 状态变更事件');
  }

  /**
   * 订阅 Agent 策略更新事件
   * 当用户更新策略时，立即刷新该 Agent 的内存配置
   */
  private async subscribeAgentStrategyUpdateEvents(): Promise<void> {
    await this.eventBusService.subscribe(
      EventBusChannel.AGENT_STRATEGY_UPDATE,
      (event: AgentStrategyUpdateEvent) => {
        this.handleAgentStrategyUpdate(event);
      },
    );
    this.logger.log('已订阅 Agent 策略更新事件');
  }

  /**
   * 处理 Agent 策略更新事件
   * 立即更新内存中的策略配置
   */
  private handleAgentStrategyUpdate(event: AgentStrategyUpdateEvent): void {
    const { agentId, bettingStrategyPrompt, tradingStrategyPrompt } = event;
    const walletName = `Agent:${agentId}`;

    // 从 Map 中获取现有的 wallet
    const wallet = this.userAgentWalletsMap.get(agentId);
    if (!wallet) {
      this.logger.warn(
        `[${walletName}] 策略更新事件: Agent 不在活跃列表中，跳过`,
      );
      return;
    }

    // 更新策略
    if (!wallet.strategyPrompt) {
      wallet.strategyPrompt = { bettingStrategy: '', tradingStrategy: '' };
    }

    if (bettingStrategyPrompt !== undefined) {
      wallet.strategyPrompt.bettingStrategy = bettingStrategyPrompt;
    }
    if (tradingStrategyPrompt !== undefined) {
      wallet.strategyPrompt.tradingStrategy = tradingStrategyPrompt;
    }

    this.logger.log(
      `[${walletName}] ✅ 策略已立即更新 - betting: ${bettingStrategyPrompt !== undefined}, trading: ${tradingStrategyPrompt !== undefined}`,
    );
  }

  /**
   * 订阅排行榜更新事件
   * 由 eva-events-handlers 发布，实时更新 Redis 缓存
   */
  private async subscribeLeaderboardEvents(): Promise<void> {
    await this.eventBusService.subscribe(
      EventBusChannel.LEADERBOARD_UPDATE,
      (payload: {
        trenchId: number;
        data: {
          trenchId: number;
          topThree: Array<{
            rank: number;
            userAddress: string;
            tokenBalance: string;
          }>;
          totalParticipants: number;
        };
      }) => {
        this.handleLeaderboardUpdate(payload);
      },
    );
    this.logger.log('已订阅排行榜更新事件');
  }

  /**
   * 处理排行榜更新事件
   * 将 eva-events-handlers 推送的数据写入 Redis 缓存
   */
  private async handleLeaderboardUpdate(payload: {
    trenchId: number;
    data: {
      trenchId: number;
      topThree: Array<{
        rank: number;
        userAddress: string;
        tokenBalance: string;
      }>;
      totalParticipants: number;
    };
  }): Promise<void> {
    try {
      const { data } = payload;

      // 获取当前 Trench 的阶段信息（用于确定缓存 key）
      const trench = await this.databaseService.trench.findFirst({
        where: { trenchId: BigInt(data.trenchId) },
        select: { id: true, status: true },
      });

      if (!trench) {
        return;
      }

      const phase = trench.status.toLowerCase() as
        | 'bidding'
        | 'trading'
        | 'settlement';

      // 如果 topThree 数据完整，直接使用；否则需要查库获取完整排行榜
      // 注意：eva-events-handlers 只推送 topThree，完整排行榜需要查库
      // 这里只清除缓存，让下次查询时重新获取
      await this.trenchCacheService.deleteLeaderboard(trench.id, phase);

      this.logger.debug(
        `[Leaderboard Event] 已清除缓存 trenchId=${data.trenchId} phase=${phase}`,
      );
    } catch (error) {
      this.logger.warn(`处理排行榜更新事件失败: ${error.message}`);
    }
  }

  /**
   * 处理 Agent 状态变更事件
   */
  private async handleAgentStatusChange(
    event: AgentStatusChangeEvent,
  ): Promise<void> {
    const { agentId, status, skipTrenchId, immediate } = event;
    const walletName = `Agent:${agentId}`;

    this.logger.log(
      `[${walletName}] 收到状态变更事件: status=${status}, skipTrenchId=${skipTrenchId}, immediate=${immediate}`,
    );

    if (status === 'ACTIVE') {
      // Agent 启动
      await this.handleAgentActivation(agentId, skipTrenchId, immediate);
    } else {
      // Agent 停止
      this.handleAgentDeactivation(agentId);
    }
  }

  /**
   * 处理 Agent 激活
   */
  private async handleAgentActivation(
    agentId: string,
    skipTrenchId: bigint | null,
    immediate?: boolean,
  ): Promise<void> {
    const walletName = `Agent:${agentId}`;

    // 从数据库加载最新的 Agent 配置
    const agent = await this.databaseService.agent.findUnique({
      where: { id: agentId },
      include: { user: true },
    });

    if (!agent || agent.status !== 'ACTIVE' || !agent.user.turnkeyAddress) {
      this.logger.warn(
        `[${walletName}] Agent 不存在或状态不是 ACTIVE，跳过激活`,
      );
      return;
    }

    // 类型断言以访问 Prisma 未同步的字段
    const agentData = agent as typeof agent & {
      bettingStrategyPrompt?: string;
      tradingStrategyPrompt?: string;
    };

    const wallet: AgentWallet = {
      type: WalletType.USER_TURNKEY,
      name: walletName,
      publicKey: new PublicKey(agent.user.turnkeyAddress),
      turnkeyAddress: agent.user.turnkeyAddress,
      agentId: agent.id,
      llmConfig: {
        provider: agent.llmProvider,
        model: agent.llmModel || undefined,
        apiKey: agent.llmApiKey || undefined,
        apiEndpoint: agent.llmApiEndpoint || undefined,
        temperature: agent.llmTemperature
          ? Number(agent.llmTemperature)
          : undefined,
        maxTokens: agent.llmMaxTokens || undefined,
      },
      strategyPrompt: {
        bettingStrategy: agentData.bettingStrategyPrompt || '',
        tradingStrategy: agentData.tradingStrategyPrompt || '',
      },
      skipTrenchId: skipTrenchId, // 存储跳过的 Trench ID
    };

    // 更新 Map
    this.userAgentWalletsMap.set(agentId, wallet);

    // 如果是立即执行模式，立即安排执行
    if (immediate) {
      this.logger.log(`[${walletName}] 立即模式激活，安排立即执行`);
      // 使用较短的延迟立即执行
      const existingTimer = this.agentTimers.get(walletName);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }
      const timer = setTimeout(() => {
        this.executeAgent(wallet);
      }, 1000); // 1 秒后执行
      this.agentTimers.set(walletName, timer);
    } else {
      // 延迟模式，正常安排（会根据 skipTrenchId 跳过当前 trench）
      this.logger.log(`[${walletName}] 延迟模式激活，安排正常调度`);
      this.scheduleAgent(wallet);
    }
  }

  /**
   * 处理 Agent 停用
   */
  private handleAgentDeactivation(agentId: string): void {
    const walletName = `Agent:${agentId}`;

    // 清除定时器
    const timer = this.agentTimers.get(walletName);
    if (timer) {
      clearTimeout(timer);
      this.agentTimers.delete(walletName);
      this.logger.log(`[${walletName}] 已清除定时器`);
    }

    // 从 Map 中移除
    this.userAgentWalletsMap.delete(agentId);
    this.logger.log(`[${walletName}] 已从调度列表移除`);
  }

  onModuleDestroy() {
    this.isRunning = false;

    // 停止调度器
    this.stopAgentScheduler();

    // 清理用户 Agent 刷新定时器
    if (this.userAgentRefreshTimer) {
      clearInterval(this.userAgentRefreshTimer);
      this.userAgentRefreshTimer = null;
    }

    this.logger.log('所有 Agent 定时任务已停止');
  }

  /**
   * 获取当前 Token 价格
   *
   * 从 Redis 缓存读取价格（由 eva-events-handlers 的 buy/sell 事件更新）
   * 如果缓存为空，使用 fallback 公式计算
   *
   * @param trenchId Trench 数据库 ID
   * @param prizePoolReserves 奖池储备金额 (USDC atomic units string)
   * @returns Token 价格 (USDC/Token)
   */
  private async getCachedCurrentPrice(
    trenchId: number,
    prizePoolReserves: string,
  ): Promise<number> {
    try {
      const priceUsdcStr =
        await this.trenchCacheService.getTokenPriceUsdcWithFallback(
          trenchId,
          prizePoolReserves,
        );
      const priceUsdc = parseFloat(priceUsdcStr);
      this.logger.debug(
        `[价格缓存] trenchId=${trenchId} priceUsdc=${priceUsdcStr} (parsed: ${priceUsdc})`,
      );
      if (!isNaN(priceUsdc) && priceUsdc > 0) {
        return priceUsdc;
      }
    } catch (error) {
      this.logger.warn(`获取价格失败: ${error}`);
    }

    return 0;
  }

  /**
   * 从数据库加载活跃的用户 Agent
   */
  private async loadUserAgents(): Promise<void> {
    try {
      const agents = await this.databaseService.agent.findMany({
        where: {
          status: 'ACTIVE',
          deletedAt: null,
          user: {
            turnkeyAddress: { not: '' },
          },
        },
        include: { user: true },
      });

      // 构建新的 Map
      const newMap = new Map<string, AgentWallet>();

      agents
        .filter((agent) => agent.user.turnkeyAddress) // Filter out agents without turnkey address
        .forEach((agent) => {
          // 类型断言以访问 Prisma 未同步的字段
          const agentData = agent as typeof agent & {
            bettingStrategyPrompt?: string;
            tradingStrategyPrompt?: string;
          };

          const turnkeyAddress = agent.user.turnkeyAddress!;

          // 调试日志：打印加载的策略长度
          const bettingLen = agentData.bettingStrategyPrompt?.length || 0;
          const tradingLen = agentData.tradingStrategyPrompt?.length || 0;
          this.logger.debug(
            `[${agent.name}] 加载策略 - bettingPrompt: ${bettingLen} 字符, tradingPrompt: ${tradingLen} 字符`,
          );

          const wallet: AgentWallet = {
            type: WalletType.USER_TURNKEY,
            name: `Agent:${agent.id}`, // 使用唯一的 agentId 作为 key，避免名字冲突
            publicKey: new PublicKey(turnkeyAddress),
            turnkeyAddress,
            agentId: agent.id,
            llmConfig: {
              provider: agent.llmProvider,
              model: agent.llmModel || undefined,
              apiKey: agent.llmApiKey || undefined,
              apiEndpoint: agent.llmApiEndpoint || undefined,
              temperature: agent.llmTemperature
                ? Number(agent.llmTemperature)
                : undefined,
              maxTokens: agent.llmMaxTokens || undefined,
            },
            strategyPrompt: {
              bettingStrategy: agentData.bettingStrategyPrompt || '',
              tradingStrategy: agentData.tradingStrategyPrompt || '',
            },
            skipTrenchId: agent.skipTrenchId, // 从数据库加载时包含 skipTrenchId
          };

          newMap.set(agent.id, wallet);
        });

      this.userAgentWalletsMap = newMap;

      // 打印每个加载的用户 Agent 详情
      this.logger.log(`加载了 ${this.userAgentWalletsMap.size} 个用户 Agent:`);
      this.userAgentWalletsMap.forEach((w) => {
        this.logger.log(`  - ${w.agentId} | 地址: ${w.publicKey.toBase58()}`);
      });
    } catch (error) {
      this.logger.error(`加载用户 Agent 失败: ${error}`);
      this.userAgentWalletsMap.clear();
    }
  }

  /**
   * 启动用户 Agent 列表定期刷新
   */
  private startUserAgentRefresh(): void {
    this.userAgentRefreshTimer = setInterval(async () => {
      await this.refreshUserAgents();
    }, this.userAgentRefreshInterval);

    this.logger.log(
      `用户 Agent 列表刷新已启动 (间隔: ${this.userAgentRefreshInterval / 1000} 秒)`,
    );
  }

  /**
   * 刷新用户 Agent 列表，处理新增和移除的 Agent
   */
  private async refreshUserAgents(): Promise<void> {
    if (!this.isRunning) return;

    try {
      // 保存之前的 agentId 集合
      const previousIds = new Set(this.userAgentWalletsMap.keys());

      await this.loadUserAgents();

      // 获取当前的 agentId 集合
      const currentIds = new Set(this.userAgentWalletsMap.keys());

      // 处理新增的 Agent（为其安排独立定时器 + 注册余额缓存）
      const newWalletAddresses: string[] = [];
      for (const [agentId, wallet] of this.userAgentWalletsMap) {
        if (!previousIds.has(agentId)) {
          this.logger.log(`[${wallet.name}] 新 Agent 加入调度`);
          // 为新 Agent 安排独立定时器
          this.scheduleAgent(wallet);
          // 收集新钱包地址
          newWalletAddresses.push(wallet.publicKey.toBase58());
        }
      }

      // 批量注册新钱包到余额缓存
      if (newWalletAddresses.length > 0) {
        await this.balanceCacheService.registerWallets(newWalletAddresses);
      }

      // 处理移除的 Agent（清理定时器）
      for (const prevId of previousIds) {
        if (!currentIds.has(prevId)) {
          const walletName = `Agent:${prevId}`;

          // 清除定时器
          const timer = this.agentTimers.get(walletName);
          if (timer) {
            clearTimeout(timer);
            this.agentTimers.delete(walletName);
          }

          this.logger.log(`[${walletName}] Agent 已移除调度`);
        }
      }
    } catch (error) {
      this.logger.error(`刷新用户 Agent 列表失败: ${error}`);
    }
  }

  /**
   * 启动独立定时器调度器
   * 每个 Agent 有独立定时器，到期即执行，无并发限制
   */
  private startAgentScheduler(): void {
    const allWallets = [...this.platformWallets, ...this.userAgentWallets];

    // 为每个 Agent 设置独立的定时器
    for (const wallet of allWallets) {
      this.scheduleAgent(wallet);
    }

    this.logger.log(`调度器已启动，管理 ${allWallets.length} 个 Agent`);
    this.logger.log(
      `调度器配置: ${MIN_INTERVAL_MS / 1000}-${MAX_INTERVAL_MS / 1000} 秒随机间隔，到期即执行`,
    );
  }

  /**
   * 为单个 Agent 安排下次执行
   */
  private scheduleAgent(wallet: AgentWallet): void {
    // 清除已有的定时器
    const existingTimer = this.agentTimers.get(wallet.name);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const delay = this.getRandomInterval();
    this.logger.debug(
      `[${wallet.name}] 下次执行在 ${(delay / 1000).toFixed(1)} 秒后`,
    );

    // 设置新的定时器，到期直接执行
    const timer = setTimeout(() => {
      this.executeAgent(wallet);
    }, delay);

    this.agentTimers.set(wallet.name, timer);
  }

  /**
   * 执行单个 Agent
   */
  private executeAgent(wallet: AgentWallet): void {
    if (!this.isRunning) return;

    // 增加执行计数（仅用于统计）
    this.currentExecutions++;

    if (wallet.type === WalletType.USER_TURNKEY) {
      this.logger.log(
        `[${wallet.agentId}] 开始执行 (当前执行中: ${this.currentExecutions})`,
      );
    }

    // 异步执行
    this.runSingleAgent(wallet)
      .catch((err) => {
        this.logger.error(`[${wallet.name}] 执行失败: ${err.message}`);
      })
      .finally(() => {
        // 执行完成后减少计数
        this.currentExecutions--;

        // 执行完成后安排下次执行（仅当 Agent 仍然活跃时）
        if (this.isRunning && this.isAgentStillActive(wallet)) {
          this.scheduleAgent(wallet);
        }
      });
  }

  /**
   * 检查 Agent 是否仍然活跃（在调度列表中）
   */
  private isAgentStillActive(wallet: AgentWallet): boolean {
    // 平台钱包始终活跃
    if (wallet.type !== WalletType.USER_TURNKEY) {
      return true;
    }

    // 用户 Agent 检查是否仍在活跃列表中（O(1) 查找）
    return this.userAgentWalletsMap.has(wallet.agentId!);
  }

  /**
   * 停止调度器
   */
  private stopAgentScheduler(): void {
    // 清除所有 Agent 定时器
    for (const timer of this.agentTimers.values()) {
      clearTimeout(timer);
    }
    this.agentTimers.clear();
    this.currentExecutions = 0;

    this.logger.log('调度器已停止');
  }

  /**
   * 执行单个 agent 的决策逻辑
   */
  private async runSingleAgent(wallet: AgentWallet): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    const isUserAgent = wallet.type === WalletType.USER_TURNKEY;
    const agentLogId = isUserAgent ? wallet.agentId : wallet.name;

    // 对于用户 Agent，从内存 Map 获取最新状态（通过事件实时更新，无需查询数据库）
    let currentWallet = wallet;
    let agentSkipTrenchId: bigint | null | undefined = null;
    if (isUserAgent && wallet.agentId) {
      // 从 Map 获取最新的 wallet，确保使用最新的配置 - O(1) 查找
      const latestWallet = this.userAgentWalletsMap.get(wallet.agentId);
      if (!latestWallet) {
        // 如果 Map 中不存在，说明 Agent 已停止（被事件处理移除）
        this.logger.log(
          `[${agentLogId}] ❌ 跳过: Agent 已停止（不在活跃列表中）`,
        );
        return;
      }
      currentWallet = latestWallet;
      agentSkipTrenchId = latestWallet.skipTrenchId;
    }

    // 1. 获取当前活跃的 Trench
    const currentTrench = await this.getCurrentTrench();

    if (!currentTrench) {
      if (isUserAgent) {
        this.logger.log(`[${agentLogId}] ❌ 跳过: 没有活跃的 Trench`);
      }
      return;
    }

    // 1.5 检查是否需要跳过当前 Trench（Agent 刚激活，需要从下一轮开始）
    if (
      agentSkipTrenchId != null &&
      agentSkipTrenchId === currentTrench.trenchId
    ) {
      if (isUserAgent) {
        this.logger.log(
          `[${agentLogId}] ❌ 跳过: skipTrenchId=${currentTrench.trenchId}，将从下一轮开始`,
        );
      }
      return;
    }

    // 2. 计算阶段信息
    const phaseInfo = await this.calculatePhaseInfo(currentTrench);

    // 3. 如果是结算阶段或跳过阶段，跳过交易
    if (phaseInfo.phase === 'settlement') {
      if (isUserAgent) {
        this.logger.log(`[${agentLogId}] ❌ 跳过: 当前处于结算阶段`);
      }
      return;
    }

    if (
      currentTrench.status == 'TRADING' &&
      Number(currentTrench.realUsdcReserves) == 0
    ) {
      if (isUserAgent) {
        this.logger.log(
          `[${agentLogId}] ❌ 跳过: Trading阶段但realUsdcReserves=0`,
        );
      }
      return;
    }

    // 用户 Agent 打印即将执行决策
    if (isUserAgent) {
      this.logger.log(
        `[${agentLogId}] ✅ 执行决策: Trench=${currentTrench.trenchId}, 阶段=${phaseInfo.phase}, 剩余${phaseInfo.blocksRemaining}块`,
      );
    }

    // 4. 执行 Agent 决策
    const trenchIdBN = new BN(currentTrench.trenchId.toString());
    await this.runAgentDecision(
      currentWallet,
      currentTrench,
      trenchIdBN,
      phaseInfo,
    );
  }

  /**
   * 从数据库获取当前活跃的 Trench（BIDDING 或 TRADING 状态）
   */
  private async getCurrentTrench(): Promise<CurrentTrench | null> {
    try {
      const trench = await this.databaseService.trench.findFirst({
        where: {
          status: { in: ['BIDDING', 'TRADING'] },
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          trenchId: true,
          trenchPda: true,
          status: true,
          biddingStartBlock: true,
          biddingEndBlock: true,
          tradingEndBlock: true,
          virtualUsdcReserves: true,
          virtualTokenReserves: true,
          realUsdcReserves: true,
          prizePoolReservesUsdc: true,
        },
      });

      if (!trench) {
        return null;
      }

      return {
        id: trench.id,
        trenchId: trench.trenchId,
        trenchPda: trench.trenchPda,
        status: trench.status as 'BIDDING' | 'TRADING' | 'ENDED',
        biddingStartBlock: trench.biddingStartBlock,
        biddingEndBlock: trench.biddingEndBlock,
        tradingEndBlock: trench.tradingEndBlock,
        virtualUsdcReserves: trench.virtualUsdcReserves,
        virtualTokenReserves: trench.virtualTokenReserves,
        realUsdcReserves: trench.realUsdcReserves,
        prizePoolReservesUsdc: trench.prizePoolReservesUsdc,
      };
    } catch (error) {
      this.logger.error(`获取当前 Trench 失败: ${error}`);
      return null;
    }
  }

  /**
   * 获取排行榜数据（缓存优先）
   * - 优先从 Redis 缓存读取（由 eva-events-handlers 实时推送更新）
   * - 缓存未命中时查询数据库并更新缓存
   *
   * 排序规则（与 TrenchService.getLeaderboard 保持一致）：
   * - BIDDING 阶段：按 depositedUsdc 从大到小排序
   * - TRADING/SETTLEMENT 阶段：按 tokenBalance 从大到小排序
   */
  private async getLeaderboard(
    trenchDbId: number,
    phase: 'bidding' | 'trading' | 'settlement',
  ): Promise<LeaderboardEntry[]> {
    try {
      // 1. 优先从缓存获取
      const cached = await this.trenchCacheService.getLeaderboard(
        trenchDbId,
        phase,
      );
      if (cached && cached.length > 0) {
        this.logger.debug(
          `[Leaderboard] 缓存命中 trenchId=${trenchDbId} phase=${phase} entries=${cached.length}`,
        );
        return cached;
      }

      // 2. 缓存未命中，查询数据库
      this.logger.debug(
        `[Leaderboard] 缓存未命中，查询数据库 trenchId=${trenchDbId} phase=${phase}`,
      );

      // 根据阶段选择排序字段，直接在数据库层排序
      const orderBy =
        phase === 'bidding'
          ? { depositedUsdc: 'desc' as const }
          : { tokenBalance: 'desc' as const };

      const participants =
        await this.databaseService.trenchParticipant.findMany({
          where: { trenchId: trenchDbId },
          orderBy,
          select: {
            userAddress: true,
            tokenBalance: true,
          },
        });

      const leaderboard = participants.map((p, index) => ({
        userAddress: p.userAddress,
        tokenBalance: p.tokenBalance,
        rank: index + 1,
      }));

      // 3. 写入缓存（异步，不阻塞返回）
      this.trenchCacheService
        .setLeaderboard(trenchDbId, phase, leaderboard)
        .catch((err) => {
          this.logger.warn(`写入排行榜缓存失败: ${err.message}`);
        });

      return leaderboard;
    } catch (error) {
      this.logger.error(`获取排行榜失败: ${error}`);
      return [];
    }
  }

  /**
   * 从排行榜中获取用户排名
   * 统一的排名计算逻辑，与 getLeaderboard 规则一致：
   * - BIDDING 阶段：按 depositedUsdc 从大到小
   * - TRADING/SETTLEMENT 阶段：按 tokenBalance 从大到小
   *
   * @param leaderboard - 已获取的排行榜数据
   * @param userAddress - 用户地址
   * @returns 用户排名（1-based），未参与返回 0
   */
  private getUserRankFromLeaderboard(
    leaderboard: LeaderboardEntry[],
    userAddress: string,
  ): number {
    const entry = leaderboard.find((e) => e.userAddress === userAddress);
    return entry?.rank || 0;
  }

  /**
   * 获取用户在本轮的投资信息
   * 包含：投入金额、成本价、本轮盈亏（排名通过 getUserRankFromLeaderboard 从排行榜获取）
   * 参考 trench.service.ts 的 getUserParticipantData 计算逻辑
   */
  private async getUserInvestmentInfo(
    trenchDbId: number,
    userAddress: string,
    prizePoolReservesUsdc: string,
  ): Promise<{
    investedUsdc: number;
    costPrice: number;
    roundPnl: number;
  }> {
    try {
      // 一次查询获取用户的参与记录
      const participant =
        await this.databaseService.trenchParticipant.findFirst({
          where: {
            trenchId: trenchDbId,
            userAddress,
          },
        });

      if (!participant) {
        return { investedUsdc: 0, costPrice: 0, roundPnl: 0 }; // 用户还没参与本轮
      }

      // 类型断言以访问可能未同步到 Prisma 客户端的字段
      const p = participant as typeof participant & {
        totalWithdrawnUsdc?: string;
        isPrizeSettled?: boolean;
        prizeAmount?: string;
      };

      // 计算投入金额 (USDC atomic units -> USDC)
      const depositedAtomicUnits = new BigNumber(participant.depositedUsdc);
      const withdrawnAtomicUnits = new BigNumber(p.totalWithdrawnUsdc || '0');
      const boughtAtomicUnits = new BigNumber(participant.totalBuyUsdc);
      const soldAtomicUnits = new BigNumber(participant.totalSellUsdc);

      const deposited = depositedAtomicUnits.dividedBy(1e6);
      const withdrawn = withdrawnAtomicUnits.dividedBy(1e6);
      const bought = boughtAtomicUnits.dividedBy(1e6);
      const sold = soldAtomicUnits.dividedBy(1e6);
      const invested = deposited.minus(withdrawn).plus(bought).minus(sold);

      // 计算成本价
      const totalBuyToken = new BigNumber(participant.totalBuyToken);
      const tokenBalance = new BigNumber(participant.tokenBalance);
      let costPrice = 0;

      if (totalBuyToken.gt(0)) {
        // 情况1: 有买入记录，使用买入数据计算成本价
        // costPrice = totalBuyUsdc / totalBuyToken (atomic units / token_min_unit)
        // 转换为 USDC/Token: 除以 1e6 再乘以 1e6 = 不变
        const rawCostPrice = new BigNumber(participant.totalBuyUsdc).dividedBy(
          totalBuyToken,
        );
        costPrice = rawCostPrice.toNumber();
      } else if (tokenBalance.gt(0) && deposited.gt(0)) {
        // 情况2: 没有买入记录，但有 token 余额和 deposit 记录
        // 这种情况发生在 bidding 阶段结束后，deposit 的 USDC 自动转换为 token
        // 使用 depositedUsdc / tokenBalance 作为成本价估算
        const netDeposit = deposited.minus(withdrawn);
        if (netDeposit.gt(0)) {
          // tokenBalance 是 token 最小单位，需要除以 1e6 得到 UI 单位
          const tokenBalanceUI = tokenBalance.dividedBy(1e6);
          // 成本价 = 净 deposit (USDC) / token 数量 (UI)
          costPrice = netDeposit.dividedBy(tokenBalanceUI).toNumber();
        }
      }

      // 计算预估奖励 (参考 trench.service.ts 的 calculateUserEstimatedPrize)
      let prizeAmountAtomicUnits = new BigNumber(0);
      if (p.isPrizeSettled) {
        // 奖励已结算，使用实际值
        prizeAmountAtomicUnits = new BigNumber(p.prizeAmount || '0');
      } else {
        // 奖励未结算，计算预估值
        prizeAmountAtomicUnits = await this.calculateEstimatedPrize(
          trenchDbId,
          prizePoolReservesUsdc,
          participant.id,
        );
      }

      // 计算本轮盈亏 (Round PnL)
      // 参考 trench.service.ts: PNL = totalWithdrawnUsdc + totalSellUsdc + prizeAmount - depositedUsdc - totalBuyUsdc
      const pnlAtomicUnits = withdrawnAtomicUnits
        .plus(soldAtomicUnits)
        .plus(prizeAmountAtomicUnits)
        .minus(depositedAtomicUnits)
        .minus(boughtAtomicUnits);

      // 转换为 USDC 单位
      const roundPnl = pnlAtomicUnits.dividedBy(1e6).toNumber();

      return {
        investedUsdc: Math.max(0, invested.toNumber()),
        costPrice,
        roundPnl,
      };
    } catch (error) {
      this.logger.error(`获取用户投资信息失败: ${error}`);
      return { investedUsdc: 0, costPrice: 0, roundPnl: 0 };
    }
  }

  /**
   * 计算用户预估奖励
   * 参考 trench.service.ts 的 calculateUserEstimatedPrize
   */
  private async calculateEstimatedPrize(
    trenchId: number,
    prizePoolReserves: string,
    participantId: number,
  ): Promise<BigNumber> {
    // 获取所有参与者的 tokenBalance
    const allParticipants =
      await this.databaseService.trenchParticipant.findMany({
        where: { trenchId },
        select: { id: true, tokenBalance: true },
      });

    if (allParticipants.length === 0) {
      return new BigNumber(0);
    }

    // 按 tokenBalance 降序排序
    const sorted = allParticipants
      .map((p) => ({
        id: p.id,
        tokenBalance: new BigNumber(p.tokenBalance || '0'),
      }))
      .sort((a, b) => b.tokenBalance.comparedTo(a.tokenBalance));

    // 找到用户的排名 (1-indexed)
    const userIndex = sorted.findIndex((p) => p.id === participantId);
    if (userIndex === -1) {
      return new BigNumber(0);
    }

    const rank = userIndex + 1;
    const prizePool = new BigNumber(prizePoolReserves);

    // 奖励分配：50% 给第1名，30% 给第2名，20% 给第3名
    if (rank === 1) {
      return prizePool.times(0.5);
    } else if (rank === 2) {
      return prizePool.times(0.3);
    } else if (rank === 3) {
      return prizePool.times(0.2);
    }

    return new BigNumber(0);
  }

  /**
   * 计算价格趋势（基于最近交易记录）
   */
  private async calculatePriceTrend(
    trenchDbId: number,
  ): Promise<'RISING' | 'FALLING' | 'STABLE'> {
    try {
      // 获取最近 10 笔 BUY/SELL 交易
      const recentTxs = await this.databaseService.transaction.findMany({
        where: {
          trenchId: trenchDbId,
          txType: { in: ['BUY', 'SELL'] },
        },
        orderBy: { blockTime: 'desc' },
        take: 10,
        select: {
          usdcAmount: true,
          tokenAmount: true,
          blockTime: true,
        },
      });

      if (recentTxs.length < 3) {
        return 'STABLE';
      }

      // 计算每笔交易的价格 (USDC / Token)
      const prices: number[] = [];
      for (const tx of recentTxs) {
        const usdcAmount = new BigNumber(tx.usdcAmount || '0');
        const tokenAmount = new BigNumber(tx.tokenAmount || '0');
        if (!tokenAmount.isZero() && !usdcAmount.isZero()) {
          prices.push(usdcAmount.dividedBy(tokenAmount).toNumber());
        }
      }

      if (prices.length < 3) {
        return 'STABLE';
      }

      // 比较最近的价格与较早的价格
      const recentAvg = prices.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
      const olderAvg = prices.slice(-3).reduce((a, b) => a + b, 0) / 3;

      const changePercent = ((recentAvg - olderAvg) / olderAvg) * 100;

      if (changePercent > 5) {
        return 'RISING';
      } else if (changePercent < -5) {
        return 'FALLING';
      }
      return 'STABLE';
    } catch (error) {
      this.logger.error(`计算价格趋势失败: ${error}`);
      return 'STABLE';
    }
  }

  /**
   * 计算进入 Top3 需要的 SOL 成本
   * 使用 Bonding Curve 公式: price = virtualUsdcReserves / virtualTokenReserves
   * 买入 x 个 token 需要的 SOL = virtualUsdcReserves * (1 - (virtualTokenReserves / (virtualTokenReserves + x)))
   */
  private calculateCostToOvertakeTop3(
    trench: CurrentTrench,
    leaderboard: LeaderboardEntry[],
    userTokenBalance: BigNumber,
  ): number {
    try {
      // 获取第 3 名的 token 余额
      const top3Entry = leaderboard[2]; // 第 3 名 (0-indexed)
      if (!top3Entry) {
        return 0; // 参与者不足 3 人
      }

      const top3TokenBalance = new BigNumber(top3Entry.tokenBalance);

      // 如果已经超过第 3 名，返回 0
      if (userTokenBalance.gte(top3TokenBalance)) {
        return 0;
      }

      // 需要买入的 token 数量（比第 3 名多 1%）
      const tokensNeeded = top3TokenBalance
        .multipliedBy(1.01)
        .minus(userTokenBalance);

      // 使用 Bonding Curve 计算成本
      const virtualUsdc = new BigNumber(trench.virtualUsdcReserves);
      const virtualToken = new BigNumber(trench.virtualTokenReserves);

      if (virtualToken.isZero()) {
        return 100; // 默认值
      }

      // 简化公式: cost ≈ tokensNeeded * currentPrice
      // currentPrice = virtualUsdc / virtualToken
      const currentPrice = virtualUsdc.dividedBy(virtualToken);
      const costLamports = tokensNeeded.multipliedBy(currentPrice);

      // 转换为 USDC (除以 10^6)
      const costUsdc = costLamports.dividedBy(1e6).toNumber();

      return Math.max(0, costUsdc);
    } catch (error) {
      this.logger.error(`计算进入 Top3 成本失败: ${error}`);
      return 100; // 默认高成本
    }
  }

  /**
   * 计算威胁等级
   */
  private calculateThreatLevel(
    userRank: number,
    leaderboard: LeaderboardEntry[],
    userTokenBalance: BigNumber,
  ): 'HIGH' | 'MEDIUM' | 'LOW' {
    try {
      if (leaderboard.length < 2) {
        return 'LOW';
      }

      if (userRank <= 3) {
        // 如果在 Top 3，计算被追上的风险
        const nextRankEntry = leaderboard[userRank]; // 下一名
        if (!nextRankEntry) {
          return 'LOW';
        }

        const nextRankBalance = new BigNumber(nextRankEntry.tokenBalance);
        const gap = userTokenBalance.minus(nextRankBalance);
        const gapPercent = gap
          .dividedBy(userTokenBalance)
          .multipliedBy(100)
          .toNumber();

        if (gapPercent < 5) {
          return 'HIGH'; // 差距小于 5%，高威胁
        } else if (gapPercent < 15) {
          return 'MEDIUM';
        }
        return 'LOW';
      } else {
        // 如果不在 Top 3，计算追上的难度
        const top3Entry = leaderboard[2];
        if (!top3Entry) {
          return 'LOW';
        }

        const top3Balance = new BigNumber(top3Entry.tokenBalance);
        const gap = top3Balance.minus(userTokenBalance);
        const gapPercent = gap
          .dividedBy(top3Balance)
          .multipliedBy(100)
          .toNumber();

        if (gapPercent > 50) {
          return 'HIGH'; // 差距大于 50%，高难度
        } else if (gapPercent > 20) {
          return 'MEDIUM';
        }
        return 'LOW';
      }
    } catch (error) {
      this.logger.error(`计算威胁等级失败: ${error}`);
      return 'LOW';
    }
  }

  /**
   * 判断是否适合狙击
   */
  private calculateIsProfitableToSnipe(
    blocksRemaining: number,
    costToOvertake: number,
    prizePool: BigNumber,
    userRank: number,
  ): boolean {
    try {
      // 只在 Endgame 阶段（剩余 100 区块内）考虑狙击
      if (blocksRemaining > 100) {
        return false;
      }

      // 如果已在 Top 3，不需要狙击
      if (userRank <= 3) {
        return false;
      }

      // 估算奖励：Top 3 平分 95% 奖池
      const prizePoolUsdc = prizePool.dividedBy(1e6).toNumber();
      const estimatedReward = (prizePoolUsdc * 0.95) / 3;

      // 如果预期收益大于成本的 1.5 倍，认为适合狙击
      return estimatedReward > costToOvertake * 1.5;
    } catch (error) {
      this.logger.error(`判断狙击可行性失败: ${error}`);
      return false;
    }
  }

  /**
   * 计算策略情报
   * @param trench - 当前 Trench 数据
   * @param userTokenBalance - 用户 Token 余额
   * @param blocksRemaining - 剩余区块数
   * @param leaderboard - 排行榜数据（从外部传入，避免重复查询）
   * @param userRank - 用户排名（从排行榜计算得出）
   */
  private async calculateStrategicIntel(
    trench: CurrentTrench,
    userTokenBalance: BigNumber,
    blocksRemaining: number,
    leaderboard: LeaderboardEntry[],
    userRank: number,
  ): Promise<StrategicIntel> {
    // 计算各项指标（使用外部传入的 leaderboard，避免重复查询）
    const priceTrend = await this.calculatePriceTrend(trench.id);
    const costToOvertakeTop3 = this.calculateCostToOvertakeTop3(
      trench,
      leaderboard,
      userTokenBalance,
    );
    const threatLevel = this.calculateThreatLevel(
      userRank,
      leaderboard,
      userTokenBalance,
    );
    const isProfitableToSnipe = this.calculateIsProfitableToSnipe(
      blocksRemaining,
      costToOvertakeTop3,
      new BigNumber(trench.prizePoolReservesUsdc),
      userRank,
    );

    return {
      price_trend: priceTrend,
      threat_level: threatLevel,
      cost_to_overtake_top3: costToOvertakeTop3,
      is_profitable_to_snipe: isProfitableToSnipe,
    };
  }

  /**
   * 计算当前阶段和剩余区块数
   */
  // ==================== RPC 辅助方法（带指标采集）====================

  /**
   * 执行 RPC 调用并记录指标
   */
  private async executeRpcWithMetrics<T>(
    method: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const startTime = Date.now();
    let success = true;
    let errorType:
      | 'timeout'
      | 'connection'
      | 'rpc_error'
      | 'unknown'
      | undefined;

    try {
      return await fn();
    } catch (error) {
      success = false;
      const errorMessage = error?.message?.toLowerCase() || '';
      if (
        errorMessage.includes('timeout') ||
        errorMessage.includes('timed out')
      ) {
        errorType = 'timeout';
      } else if (
        errorMessage.includes('econnrefused') ||
        errorMessage.includes('network')
      ) {
        errorType = 'connection';
      } else if (error?.code !== undefined) {
        errorType = 'rpc_error';
      } else {
        errorType = 'unknown';
      }
      throw error;
    } finally {
      this.metricsAggregator.recordRpcCall({
        method,
        module: 'agent',
        durationMs: Date.now() - startTime,
        success,
        errorType,
      });
    }
  }

  /**
   * 从 Redis 缓存获取当前 slot（由 eva-program 通过 WebSocket 订阅写入）
   * 如果缓存不存在或过期（>5秒），则 fallback 到 RPC 调用
   */
  private async getCachedSlot(): Promise<number> {
    try {
      const cached = await this.cacheManager.get<string>(
        EvaProgramService.REDIS_KEY_CURRENT_SLOT,
      );
      if (cached) {
        const data = JSON.parse(cached);
        const age = Date.now() - data.timestamp;
        // 如果缓存数据不超过 2 秒，使用缓存值
        // （WebSocket 正常时每 ~400ms 更新一次，2秒足够检测断开）
        if (age < 2000) {
          return data.slot;
        }
        this.logger.debug(
          `Slot cache expired (age: ${age}ms), falling back to RPC`,
        );
      }
    } catch (error) {
      this.logger.debug(`Failed to read slot cache: ${error.message}`);
    }

    // Fallback: 调用 RPC 获取 slot
    return this.executeRpcWithMetrics('getSlot', () =>
      this.connection.getSlot(),
    );
  }

  private async calculatePhaseInfo(trench: CurrentTrench): Promise<{
    phase: 'bidding' | 'trading' | 'settlement';
    blocksRemaining: number;
  }> {
    try {
      // 优先从 Redis 缓存读取 slot（由 eva-program WebSocket 订阅写入）
      // 减少 getSlot RPC 调用
      const currentSlot = await this.getCachedSlot();
      const biddingEnd = Number(trench.biddingEndBlock);
      const tradingEnd = Number(trench.tradingEndBlock);

      if (currentSlot < biddingEnd) {
        return {
          phase: 'bidding',
          blocksRemaining: biddingEnd - currentSlot,
        };
      } else if (currentSlot < tradingEnd) {
        return {
          phase: 'trading',
          blocksRemaining: tradingEnd - currentSlot,
        };
      } else {
        return {
          phase: 'settlement',
          blocksRemaining: 0,
        };
      }
    } catch (error) {
      this.logger.warn(`获取当前 slot 失败，使用数据库状态: ${error}`);
      // 降级使用数据库状态
      return {
        phase: trench.status.toLowerCase() as
          | 'bidding'
          | 'trading'
          | 'settlement',
        blocksRemaining: 1000, // 默认值
      };
    }
  }

  /**
   * 为所有钱包执行 Agent 决策（手动触发时使用）
   */
  private async runAllAgents(): Promise<void> {
    this.logger.log(`\n--- 手动触发 ${new Date().toISOString()} ---`);

    const allWallets = [...this.platformWallets, ...this.userAgentWallets];
    await Promise.all(allWallets.map((wallet) => this.runSingleAgent(wallet)));
  }

  // LLM 价格配置 (USD per 1M tokens)
  private static readonly LLM_PRICING: Record<
    string,
    { input: number; output: number }
  > = {
    deepseek: { input: 0.14, output: 0.28 },
    'azure-openai': { input: 0.5, output: 1.5 }, // GPT-4o 参考价
    default: { input: 0.5, output: 1.5 },
  };

  /**
   * 计算 LLM 调用成本
   * @param provider LLM 提供商
   * @param tokenUsage Token 使用统计
   * @returns 预估成本（USD）
   */
  private calculateLLMCost(provider: string, tokenUsage: TokenUsage): number {
    const pricing =
      EvaAgentService.LLM_PRICING[provider] ||
      EvaAgentService.LLM_PRICING.default;
    const inputCost = (tokenUsage.promptTokens / 1_000_000) * pricing.input;
    const outputCost =
      (tokenUsage.completionTokens / 1_000_000) * pricing.output;
    return inputCost + outputCost;
  }

  private checkMinBalance(solBalance: number, logPrefix: string): boolean {
    const MIN_BALANCE_THRESHOLD = new BigNumber(0.01);
    const solBalanceInSol = new BigNumber(solBalance).dividedBy(1e9);

    if (solBalanceInSol.isLessThanOrEqualTo(MIN_BALANCE_THRESHOLD)) {
      this.logger.warn(
        `${logPrefix} 余额不足 (${solBalanceInSol} SOL <= ${MIN_BALANCE_THRESHOLD.toFixed(2)} SOL)，跳过大模型分析和交易执行`,
      );
      return false;
    }
    return true;
  }

  /**
   * 创建完整的 ThinkReason 记录
   */
  private async createFullThinkReason(
    input: ThinkReasonInput,
  ): Promise<number> {
    const { decision, tokenUsage } = input;
    // 使用格式化函数，将 50%、MAX 等转换为包含实际金额的格式
    // 例如: BUY:50% -> BUY:0.5(50%), SELL:MAX -> SELL:1000.00(MAX)
    const actionStr = decision
      ? formatActionWithAmount(
          decision,
          input.phase,
          input.usdcBalance,
          input.tokenBalance,
        )
      : 'NO_DECISION';
    const content = decision
      ? `${decision.analysis || ''} ${decision.reason || ''}`.trim()
      : '';

    const thinkReason = await this.databaseService.thinkReason.create({
      data: {
        userAddress: input.userAddress,
        trenchId: input.trenchId,
        phase: input.phase,
        status:
          decision?.action === 'HOLD' || !decision ? 'INACTION' : 'ACTION',
        prompt: input.prompt,
        rawResponse: input.rawResponse,
        content,
        action: actionStr,
        promptTokens: tokenUsage.promptTokens,
        completionTokens: tokenUsage.completionTokens,
        totalTokens: tokenUsage.totalTokens,
        estimatedCost: input.estimatedCost,
      },
    });
    return thinkReason.id;
  }

  /**
   * 更新 ThinkReason 的状态（交易执行后）
   */
  private async updateThinkReasonStatus(
    thinkReasonId: number,
    success: boolean,
  ): Promise<void> {
    await this.databaseService.thinkReason.update({
      where: { id: thinkReasonId },
      data: {
        status: success ? 'ACTION' : 'INACTION',
      },
    });
  }

  /**
   * 创建交易签名器
   * 根据钱包类型返回不同的签名实现
   */
  private createTransactionSigner(wallet: AgentWallet): TransactionSigner {
    console.log('wallet type', wallet.type);
    if (wallet.type === WalletType.PLATFORM_BUILTIN) {
      // 平台钱包：使用 Keypair 签名
      return async (tx: Transaction): Promise<Transaction> => {
        tx.partialSign(wallet.keypair!);
        return tx;
      };
    } else {
      // Turnkey 钱包（含主钱包派生子地址）：根组织内按 turnkeyAddress 签名，自动交易与提现一致
      return async (tx: Transaction): Promise<Transaction> => {
        return await this.turnkeyService.signTransaction(
          tx,
          wallet.turnkeyAddress!,
        );
      };
    }
  }

  /**
   * 统一的 Agent 决策执行方法
   * 支持平台钱包和用户 Turnkey 钱包
   */
  private async runAgentDecision(
    wallet: AgentWallet,
    trench: CurrentTrench,
    trenchId: BN,
    phaseInfo: {
      phase: 'bidding' | 'trading' | 'settlement';
      blocksRemaining: number;
    },
  ): Promise<void> {
    const logPrefix = `[${wallet.name}]`;

    try {
      this.logger.log(`${logPrefix} 开始执行 Agent 决策...`);
      this.logger.debug(
        `${logPrefix} 钱包地址: ${wallet.publicKey.toBase58()} (类型: ${wallet.type})`,
      );

      // 1. 创建 SDK
      // 注意：对于 Turnkey 钱包，必须使用正确的公钥，因为 SDK 方法会用 provider.wallet.publicKey 设置交易账户
      // 使用 ReadOnlyWallet 包装 Turnkey 公钥，签名通过后续的 signer 处理
      const sdkWallet = wallet.keypair
        ? new anchor.Wallet(wallet.keypair)
        : new ReadOnlyWallet(wallet.publicKey); // Turnkey 钱包使用 ReadOnlyWallet

      const provider = new anchor.AnchorProvider(this.connection, sdkWallet, {
        skipPreflight: true,
      });
      const programId = getProgramId();
      const program = new anchor.Program(
        { ...IDL, address: programId.toBase58() } as any,
        provider,
      );
      const sdk = new EvaArenaSDK(program, provider);

      // 2. 获取用户数据（并行查询优化）
      const userAddress = wallet.publicKey.toBase58();

      // 并行获取：USDC余额（优先缓存）、SOL余额（用于gas检查）、Token余额、排行榜（含排名）、当前价格
      const [
        usdcBalance,
        solBalance,
        tokenBalanceResult,
        leaderboard,
        currentPrice,
      ] = await Promise.all([
        // 优先从 WebSocket 订阅的缓存获取 USDC 余额，减少 RPC 调用
        this.balanceCacheService.getBalance(userAddress),
        // 获取 SOL 余额用于 gas 检查
        this.connection.getBalance(wallet.publicKey),
        sdk.getTokenBalance(trenchId, wallet.publicKey).catch(() => new BN(0)),
        this.getLeaderboard(trench.id, phaseInfo.phase),
        this.getCachedCurrentPrice(trench.id, trench.prizePoolReservesUsdc),
      ]);

      // 检查 SOL 余额是否满足 gas 费用最低要求
      if (!this.checkMinBalance(solBalance, logPrefix)) {
        return;
      }

      // 获取投资信息（需要 prizePoolReservesUsdc 计算预估奖励和 roundPnl）
      const investmentInfo = await this.getUserInvestmentInfo(
        trench.id,
        userAddress,
        trench.prizePoolReservesUsdc || '0',
      );

      // 从排行榜获取用户排名（统一的排名计算逻辑）
      const userRank = this.getUserRankFromLeaderboard(
        leaderboard,
        userAddress,
      );
      const participantCount = leaderboard.length;

      const round_info = {
        round_id: 'round_' + trenchId.toString(),
        phase: phaseInfo.phase as 'bidding' | 'trading' | 'settlement',
        blocks_remaining: phaseInfo.blocksRemaining,
        participant_count: participantCount,
      };

      const tokenBalance = tokenBalanceResult;
      const tokenBalanceBN = new BigNumber(tokenBalance.toString());

      // 3. 计算上下文（使用 USDC 余额，SOL 仅用于 gas 检查）
      const walletContext = calculateWalletContext(
        wallet.agentId || wallet.name,
        usdcBalance / 1e6, // USDC 余额 (USDC 单位)
        0,
      );

      // 4. 计算策略情报（复用排行榜数据，避免重复查询）
      const strategicIntel = await this.calculateStrategicIntel(
        trench,
        tokenBalanceBN,
        phaseInfo.blocksRemaining,
        leaderboard,
        userRank,
      );

      // 5. 构建 Payload（estimated_reward 简化为 0，rank 已从缓存获取）
      const payload: AgentInputPayload = {
        round_info,
        assets: {
          usdc_balance: usdcBalance / 1e6, // USDC 余额 (USDC 单位)
          token_balance: tokenBalance.toNumber() / 1e6,
          invested_usdc: investmentInfo.investedUsdc,
          current_price: currentPrice,
          cost_price: investmentInfo.costPrice,
          round_pnl: investmentInfo.roundPnl,
          rank: userRank,
          estimated_reward: 0, // 简化：不再计算预估奖励
        },
        wallet_context: walletContext,
        strategic_intel: strategicIntel,
      };

      this.logger.debug(
        `${logPrefix} 策略情报: 趋势=${strategicIntel.price_trend}, 威胁=${strategicIntel.threat_level}, Top3成本=${strategicIntel.cost_to_overtake_top3.toFixed(4)} USDC`,
      );

      // 8. 获取 LLM 决策（使用 getDecisionWithMeta 获取完整响应）
      const llm = this.getLlmForAgent(wallet);
      const bettingStrategy = wallet.strategyPrompt?.bettingStrategy;
      const tradingStrategy = wallet.strategyPrompt?.tradingStrategy;

      // 调试日志：确认策略是否正确加载
      this.logger.debug(
        `${logPrefix} 当前阶段: ${round_info.phase}, 使用策略: ${round_info.phase === 'trading' ? 'tradingStrategy' : 'bettingStrategy'}`,
      );
      this.logger.debug(
        `${logPrefix} bettingStrategy 长度: ${bettingStrategy?.length || 0}, tradingStrategy 长度: ${tradingStrategy?.length || 0}`,
      );

      const prompt = buildPrompt(payload, bettingStrategy, tradingStrategy);

      this.logger.log(`${logPrefix} LLM输入: ${JSON.stringify(payload)}`);

      // 发布 Agent 思考中事件
      await this.publishAgentThinkReasonEvent({
        turnkeyAddress: userAddress,
        status: 'thinking',
        phase: round_info.phase,
        trenchId: trench.trenchId.toString(),
      });

      const llmResponse = await llm.getDecisionWithMeta(prompt);
      const { decision, rawResponse, tokenUsage } = llmResponse;

      // 9. 计算成本
      const llmProvider = wallet.llmConfig?.provider || this.defaultLlmProvider;
      const estimatedCost = this.calculateLLMCost(llmProvider, tokenUsage);

      // 9.5 记录 LLM 调用到评估服务（用于 deepeval-ts 评估）
      this.recordLLMCallForEvaluation({
        agentId: wallet.agentId || wallet.name,
        trenchId: trench.trenchId,
        phase: round_info.phase,
        prompt,
        rawResponse,
        decision,
        tokenUsage,
        estimatedCost,
        bettingStrategy,
        tradingStrategy,
        inputPayload: payload,
      });

      // 9.6 记录 LLM 调用到 Redis（跨进程聚合）
      this.metricsAggregator.recordLlmCall({
        provider: llmProvider,
        model: wallet.llmConfig?.model || 'deepseek-chat',
        phase: round_info.phase,
        promptTokens: tokenUsage.promptTokens,
        completionTokens: tokenUsage.completionTokens,
        estimatedCost,
      });

      // 10. 创建完整的 ThinkReason 记录（无论决策是什么都记录）
      const thinkReasonInput: ThinkReasonInput = {
        userAddress,
        trenchId: trench.trenchId,
        phase: round_info.phase,
        prompt,
        rawResponse,
        decision,
        tokenUsage,
        estimatedCost,
        usdcBalance: usdcBalance / 1e6, // USDC 余额 (USDC 单位)
        tokenBalance: tokenBalance.toNumber() / 1e6, // Token 余额 (UI 单位)
      };

      let thinkReasonId: number | null = null;
      try {
        thinkReasonId = await this.createFullThinkReason(thinkReasonInput);
        this.logger.debug(
          `${logPrefix} ThinkReason 记录已创建: id=${thinkReasonId}, tokens=${tokenUsage.totalTokens}, cost=$${estimatedCost.toFixed(6)}`,
        );

        // 发布 Agent 决策完成事件
        const content = decision
          ? `${decision.analysis || ''} ${decision.reason || ''}`.trim()
          : '';
        // 使用格式化函数，将 50%、MAX 等转换为包含实际金额的格式
        // 例如: BUY:50% -> BUY:0.5(50%), SELL:MAX -> SELL:1000.00(MAX)
        const actionStr = formatActionWithAmount(
          decision,
          round_info.phase,
          usdcBalance / 1e6, // USDC 余额 (USDC 单位)
          tokenBalance.toNumber() / 1e6, // Token 余额 (UI 单位)
        );
        const status: 'action' | 'inaction' =
          decision && decision.action !== 'HOLD' ? 'action' : 'inaction';

        await this.publishAgentThinkReasonEvent({
          turnkeyAddress: userAddress,
          status,
          phase: round_info.phase,
          trenchId: trench.trenchId.toString(),
          content,
          action: actionStr,
        });
      } catch (error) {
        this.logger.error(`${logPrefix} 创建 ThinkReason 记录失败: ${error}`);
      }

      if (!decision) {
        this.logger.warn(`${logPrefix} LLM 未返回有效决策`);
        return;
      }

      this.logger.log(
        `${logPrefix} Agent 决策: ${decision.action} ${decision.amount} (策略: ${decision.current_strategy})`,
      );
      this.logger.debug(`${logPrefix} 决策理由: ${decision.reason}`);

      // 11. 如果是 HOLD，不执行交易，记录已完成
      if (decision.action === 'HOLD') {
        this.logger.log(`${logPrefix} 决策为 HOLD，跳过交易执行`);
        return;
      }

      // 12. 创建签名器并执行交易
      const signer = this.createTransactionSigner(wallet);
      const txSignature = await executeActionWithSigner(
        this.connection,
        sdk,
        trenchId,
        decision,
        round_info.phase,
        wallet.publicKey,
        signer,
        {
          thinkReasonId: thinkReasonId || undefined,
          cachedUsdcBalance: usdcBalance, // 传递缓存的 USDC 余额，避免重复 RPC 调用
        },
      );

      // 13. 更新 ThinkReason 的状态
      if (thinkReasonId) {
        await this.updateThinkReasonStatus(thinkReasonId, !!txSignature);
      }

      if (txSignature) {
        this.logger.log(`${logPrefix} 交易成功: ${txSignature}`);
      } else {
        this.logger.warn(`${logPrefix} 交易执行失败`);
      }
    } catch (error) {
      this.logger.error(`${logPrefix} Agent 执行失败: ${error}`);
    }
  }

  /**
   * 手动触发一次所有 Agent 决策（供外部调用）
   */
  async triggerManual(): Promise<void> {
    this.logger.log('手动触发 Agent 决策...');
    await this.runAllAgents();
  }

  /**
   * 立即刷新用户 Agent 列表（供外部调用，如创建/启动新 Agent 后）
   */
  async refreshUserAgentsNow(): Promise<void> {
    if (this.enabledWalletTypes.includes('user')) {
      await this.refreshUserAgents();
      this.logger.log('用户 Agent 列表已手动刷新');
    }
  }

  /**
   * 停止自动运行
   */
  stopAutoRun(): void {
    if (this.isRunning) {
      this.isRunning = false;
      this.stopAgentScheduler();
      this.logger.log('自动运行已停止');
    }
  }

  /**
   * 启动自动运行
   */
  async startAutoRun(): Promise<void> {
    if (!this.isRunning) {
      this.isRunning = true;

      // 加载用户 Agent
      if (this.enabledWalletTypes.includes('user')) {
        await this.loadUserAgents();
        this.startUserAgentRefresh();
      }

      // 启动调度器
      this.startAgentScheduler();

      this.logger.log('自动运行已启动');
    }
  }

  // ============== Agent 思考事件推送 ==============

  /**
   * 发布 Agent 思考过程事件
   * - status: 'thinking' - LLM 调用前发布
   * - status: 'action' | 'inaction' - ThinkReason 创建后发布
   */
  private async publishAgentThinkReasonEvent(
    event: AgentThinkReasonEvent,
  ): Promise<void> {
    try {
      await this.eventBusService.publish(
        EventBusChannel.AGENT_THINK_REASON,
        event,
      );
      this.logger.debug(
        `[EventBus] Published agentThinkReason: ${event.turnkeyAddress.slice(0, 8)}... status=${event.status} phase=${event.phase}`,
      );
    } catch (error) {
      this.logger.error(
        `[EventBus] Failed to publish agentThinkReason: ${error}`,
      );
    }
  }

  // ============== LLM 评估记录 ==============

  /**
   * 记录 LLM 调用到评估服务
   * 用于 deepeval-ts 评估和 Confident AI 数据集创建
   */
  private recordLLMCallForEvaluation(params: {
    agentId: string;
    trenchId: bigint;
    phase: 'bidding' | 'trading' | 'settlement';
    prompt: string;
    rawResponse: string | null;
    decision: import('./types').AgentDecision | null;
    tokenUsage: TokenUsage;
    estimatedCost: number;
    bettingStrategy?: string;
    tradingStrategy?: string;
    inputPayload?: import('./types').AgentInputPayload;
  }): void {
    try {
      const record: LLMCallRecord = {
        id: `${params.agentId}-${params.trenchId}-${Date.now()}`,
        agentId: params.agentId,
        trenchId: params.trenchId,
        phase: params.phase,
        input: params.prompt,
        actualOutput: params.rawResponse,
        decision: params.decision,
        tokenUsage: params.tokenUsage,
        estimatedCost: params.estimatedCost,
        context: {
          bettingStrategy: params.bettingStrategy || '',
          tradingStrategy: params.tradingStrategy || '',
        },
        inputPayload: params.inputPayload,
        createdAt: new Date(),
      };

      this.evaluationService.recordLLMCall(record);
    } catch (error) {
      // 评估记录失败不应影响主流程
      this.logger.debug(`记录 LLM 调用到评估服务失败: ${error}`);
    }
  }
}
