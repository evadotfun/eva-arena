import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// @ts-expect-error - deepeval-ts module resolution requires node16/bundler
import { evaluate, EvaluationDataset, Golden, LLMTestCase } from 'deepeval-ts';

import { AppConfig } from '../../config';
import { DatabaseService } from '../../database/database.service';
import { TokenUsage } from '../llm';
import { AgentDecision, AgentInputPayload } from '../types';

/**
 * LLM 调用记录 - 用于评估
 */
export interface LLMCallRecord {
  /** 调用唯一标识 */
  id: string;
  /** Agent ID 或名称 */
  agentId: string;
  /** Trench ID */
  trenchId: bigint;
  /** 当前阶段 */
  phase: 'bidding' | 'trading' | 'settlement';
  /** 输入 prompt */
  input: string;
  /** LLM 原始输出 */
  actualOutput: string | null;
  /** 解析后的决策 */
  decision: AgentDecision | null;
  /** Token 使用统计 */
  tokenUsage: TokenUsage;
  /** 预估成本 (USD) */
  estimatedCost: number;
  /** 用户策略 (作为 context) */
  context?: {
    bettingStrategy: string;
    tradingStrategy: string;
  };
  /** 输入 payload (用于评估时参考) */
  inputPayload?: AgentInputPayload;
  /** 创建时间 */
  createdAt: Date;
}

/**
 * 评估结果
 */
export interface EvaluationResult {
  datasetAlias: string;
  totalTestCases: number;
  passedCount: number;
  failedCount: number;
  passRate: number;
  metricScores: Record<string, number>;
  createdAt: Date;
}

/**
 * EVA Agent LLM 评估服务
 *
 * 功能：
 * - 捕获 LLM 输入输出
 * - 创建评估数据集
 * - 推送到 Confident AI 平台
 * - 运行评估指标
 */
@Injectable()
export class EvaluationService implements OnModuleInit {
  private readonly logger = new Logger(EvaluationService.name);
  private readonly confidApiKey: string;
  private readonly configEnabled: boolean;
  private isEnabled: boolean = false;

  // 内存中的调用记录缓存 (可选的实时捕获)
  private callRecordsCache: LLMCallRecord[] = [];
  private readonly maxCacheSize = 1000;

  constructor(
    private readonly configService: ConfigService<AppConfig>,
    private readonly databaseService: DatabaseService,
  ) {
    const evalConfig = this.configService.get('evaluation');
    this.configEnabled = evalConfig?.enabled ?? false;
    this.confidApiKey = evalConfig?.apiKey || '';
  }

  async onModuleInit() {
    // 检查配置开关和 API Key
    if (!this.configEnabled) {
      this.logger.log('LLM 评估服务已禁用 (LLM_EVALUATION_ENABLED=false)');
      return;
    }

    if (!this.confidApiKey) {
      this.logger.warn('LLM 评估服务未启用 (缺少 CONFIDENT_API_KEY)');
      return;
    }

    this.isEnabled = true;
    this.logger.log('LLM 评估服务已启用 (Confident AI 已配置)');
  }

  /**
   * 记录 LLM 调用 (实时捕获)
   * 在 eva-agent.service.ts 中调用
   */
  recordLLMCall(record: LLMCallRecord): void {
    if (!this.isEnabled) return;

    // 添加到缓存
    this.callRecordsCache.push(record);

    // 限制缓存大小
    if (this.callRecordsCache.length > this.maxCacheSize) {
      this.callRecordsCache.shift();
    }

    this.logger.debug(
      `记录 LLM 调用: agent=${record.agentId}, phase=${record.phase}, action=${record.decision?.action || 'N/A'}`,
    );
  }

  /**
   * 从 ThinkReason 表创建评估数据集
   * ThinkReason 表记录了所有 LLM 决策的完整信息
   */
  async createDatasetFromThinkReasons(options: {
    alias: string;
    limit?: number;
    agentId?: string;
    trenchId?: bigint;
    phase?: 'bidding' | 'trading';
    startDate?: Date;
    endDate?: Date;
  }): Promise<{ dataset: EvaluationDataset; count: number }> {
    const {
      alias,
      limit = 100,
      agentId,
      trenchId,
      phase,
      startDate,
      endDate,
    } = options;

    this.logger.log(`创建数据集: alias=${alias}, limit=${limit}`);

    // 构建查询条件
    const where: any = {
      rawResponse: { not: null },
    };

    if (agentId) {
      where.userAddress = agentId;
    }
    if (trenchId) {
      where.trenchId = trenchId;
    }
    if (phase) {
      where.phase = phase;
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = startDate;
      if (endDate) where.createdAt.lte = endDate;
    }

    // 查询 ThinkReason 记录
    const thinkReasons = await this.databaseService.thinkReason.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        userAddress: true,
        trenchId: true,
        phase: true,
        prompt: true,
        rawResponse: true,
        content: true,
        action: true,
        promptTokens: true,
        completionTokens: true,
        totalTokens: true,
        estimatedCost: true,
        createdAt: true,
      },
    });

    this.logger.log(`查询到 ${thinkReasons.length} 条 ThinkReason 记录`);

    // 转换为 Golden 格式
    const goldens: Golden[] = thinkReasons.map((tr) => {
      return new Golden({
        input: tr.prompt || '',
        // actualOutput 在 Golden 中可选，评估时从 test case 获取
        context: [
          `Phase: ${tr.phase}`,
          `Action: ${tr.action}`,
          `ThinkReason ID: ${tr.id}`,
        ],
        additionalMetadata: {
          thinkReasonId: tr.id,
          userAddress: tr.userAddress,
          trenchId: tr.trenchId?.toString(),
          phase: tr.phase,
          action: tr.action,
          tokenUsage: {
            promptTokens: tr.promptTokens,
            completionTokens: tr.completionTokens,
            totalTokens: tr.totalTokens,
          },
          estimatedCost: tr.estimatedCost,
          createdAt: tr.createdAt?.toISOString(),
        },
      });
    });

    // 创建数据集
    const dataset = new EvaluationDataset({ goldens });

    return { dataset, count: goldens.length };
  }

  /**
   * 推送数据集到 Confident AI
   */
  async pushDataset(options: {
    alias: string;
    limit?: number;
    agentId?: string;
  }): Promise<{ success: boolean; count: number; error?: string }> {
    if (!this.isEnabled) {
      return {
        success: false,
        count: 0,
        error: 'Evaluation service not enabled',
      };
    }

    try {
      const { dataset, count } =
        await this.createDatasetFromThinkReasons(options);

      // 推送到 Confident AI
      await dataset.push({ alias: options.alias });

      this.logger.log(
        `数据集已推送到 Confident AI: alias=${options.alias}, count=${count}`,
      );

      return { success: true, count };
    } catch (error) {
      this.logger.error(`推送数据集失败: ${error}`);
      return {
        success: false,
        count: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 从 Confident AI 拉取数据集
   */
  async pullDataset(alias: string): Promise<EvaluationDataset | null> {
    if (!this.isEnabled) {
      this.logger.warn('Evaluation service not enabled');
      return null;
    }

    try {
      const dataset = new EvaluationDataset();
      await dataset.pull({ alias });

      this.logger.log(
        `数据集已从 Confident AI 拉取: alias=${alias}, goldens=${dataset.goldens?.length || 0}`,
      );

      return dataset;
    } catch (error) {
      this.logger.error(`拉取数据集失败: ${error}`);
      return null;
    }
  }

  /**
   * 创建测试用例
   * 从 ThinkReason 记录创建 LLMTestCase
   */
  async createTestCasesFromThinkReasons(options: {
    limit?: number;
    agentId?: string;
    trenchId?: bigint;
    phase?: 'bidding' | 'trading';
  }): Promise<LLMTestCase[]> {
    const { limit = 100, agentId, trenchId, phase } = options;

    // 构建查询条件
    const where: any = {
      rawResponse: { not: null },
    };

    if (agentId) {
      where.userAddress = agentId;
    }
    if (trenchId) {
      where.trenchId = trenchId;
    }
    if (phase) {
      where.phase = phase;
    }

    // 查询 ThinkReason 记录
    const thinkReasons = await this.databaseService.thinkReason.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        prompt: true,
        rawResponse: true,
        phase: true,
        action: true,
      },
    });

    // 转换为 LLMTestCase
    const testCases: LLMTestCase[] = thinkReasons.map((tr) => {
      return new LLMTestCase({
        input: tr.prompt || '',
        actualOutput: tr.rawResponse || '',
        context: [`Phase: ${tr.phase}`, `Expected action type: ${tr.action}`],
      });
    });

    return testCases;
  }

  /**
   * 运行评估
   * 使用 metric collection 对 test cases 进行评估
   */
  async runEvaluation(options: {
    datasetAlias?: string;
    metricCollection: string;
    limit?: number;
    agentId?: string;
  }): Promise<EvaluationResult | null> {
    if (!this.isEnabled) {
      this.logger.warn('Evaluation service not enabled');
      return null;
    }

    try {
      let testCases: LLMTestCase[];

      if (options.datasetAlias) {
        // 从 Confident AI 拉取数据集
        const dataset = await this.pullDataset(options.datasetAlias);
        if (!dataset || !dataset.goldens) {
          throw new Error(`Dataset not found: ${options.datasetAlias}`);
        }

        // 转换 goldens 为 test cases
        testCases = dataset.goldens.map((golden) => {
          return new LLMTestCase({
            input: golden.input,
            actualOutput: golden.expectedOutput || '', // 注意：可能需要调用 LLM 生成 actualOutput
            context: golden.context,
          });
        });
      } else {
        // 从数据库创建 test cases
        testCases = await this.createTestCasesFromThinkReasons({
          limit: options.limit,
          agentId: options.agentId,
        });
      }

      if (testCases.length === 0) {
        this.logger.warn('No test cases to evaluate');
        return null;
      }

      this.logger.log(
        `开始评估: ${testCases.length} 个 test cases, metric collection: ${options.metricCollection}`,
      );

      // 运行评估
      const results = await evaluate({
        llmTestCases: testCases,
        metricCollection: options.metricCollection,
      });

      // 解析结果
      const passedCount =
        results.testResults?.filter((r) => r.success).length || 0;
      const totalTestCases = testCases.length;
      const failedCount = totalTestCases - passedCount;
      const passRate = totalTestCases > 0 ? passedCount / totalTestCases : 0;

      // 计算每个 metric 的平均分
      const metricScores: Record<string, number> = {};
      // 注意: 需要根据 deepeval-ts 的实际返回结构调整
      if (results.testResults) {
        for (const testResult of results.testResults) {
          if (testResult.metricsData) {
            for (const metricData of testResult.metricsData) {
              if (!metricScores[metricData.name]) {
                metricScores[metricData.name] = 0;
              }
              metricScores[metricData.name] += metricData.score || 0;
            }
          }
        }
        // 计算平均值
        for (const name of Object.keys(metricScores)) {
          metricScores[name] /= totalTestCases;
        }
      }

      const evalResult: EvaluationResult = {
        datasetAlias: options.datasetAlias || 'direct-evaluation',
        totalTestCases,
        passedCount,
        failedCount,
        passRate,
        metricScores,
        createdAt: new Date(),
      };

      this.logger.log(
        `评估完成: total=${totalTestCases}, passed=${passedCount}, passRate=${(passRate * 100).toFixed(1)}%`,
      );

      return evalResult;
    } catch (error) {
      this.logger.error(`评估失败: ${error}`);
      return null;
    }
  }

  /**
   * 获取缓存的调用记录
   */
  getCachedRecords(): LLMCallRecord[] {
    return [...this.callRecordsCache];
  }

  /**
   * 清空缓存
   */
  clearCache(): void {
    this.callRecordsCache = [];
    this.logger.log('LLM 调用记录缓存已清空');
  }

  /**
   * 从缓存创建数据集
   */
  createDatasetFromCache(): EvaluationDataset {
    const goldens = this.callRecordsCache.map((record) => {
      return new Golden({
        input: record.input,
        context: record.context
          ? [record.context.bettingStrategy, record.context.tradingStrategy]
          : [],
        additionalMetadata: {
          agentId: record.agentId,
          trenchId: record.trenchId?.toString(),
          phase: record.phase,
          decision: record.decision,
          tokenUsage: record.tokenUsage,
          estimatedCost: record.estimatedCost,
          createdAt: record.createdAt.toISOString(),
        },
      });
    });

    return new EvaluationDataset({ goldens });
  }

  /**
   * 检查服务是否启用
   */
  isServiceEnabled(): boolean {
    return this.isEnabled;
  }
}
