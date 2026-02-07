import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ErrorCode } from '../../common/constants';
import { BusinessException } from '../../common/exceptions';
import { DatabaseService } from '../../database/database.service';
import { MetricsService } from '../../metrics/metrics.service';
import {
  ChatWizardConversationStateDto,
  ChatWizardRequestDto,
  ChatWizardResponseDto,
  GenerateFromChatRequestDto,
  GenerateFromChatResponseDto,
  GeneratePromptRequestDto,
  GeneratePromptResponseDto,
  OptimizeStrategyRequestDto,
  OptimizeStrategyResponseDto,
  StrategyOptimizePhase,
  WizardConfigResponseDto,
  WizardPhase,
} from '../dto/strategy-wizard.dto';
import {
  buildChatWizardPrompt,
  CHAT_WIZARD_SYSTEM_PROMPT,
  parseChatWizardResult,
} from './chat-wizard-prompt';
import {
  buildGenerateFromChatPrompt,
  buildSimpleGenerateFromChatPrompt,
  GENERATE_FROM_CHAT_SIMPLE_SYSTEM_PROMPT,
  GENERATE_FROM_CHAT_SYSTEM_PROMPT,
  parseGenerateFromChatResult,
} from './generate-from-chat-prompt';
import {
  buildStrategyOptimizerPrompt,
  parseStrategyOptimizeResult,
  STRATEGY_OPTIMIZER_SYSTEM_PROMPT,
  StrategyPhase,
} from './prompt';
import { generatePrompt } from './prompt-generator';
import {
  BETTING_WIZARD_CONFIG,
  getWizardConfig,
  OPTION_LABELS,
  TRADING_WIZARD_CONFIG,
} from './wizard-config';

const DEFAULT_DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';
const DEFAULT_MODEL = 'deepseek-chat';

@Injectable()
export class StrategyWizardService {
  private readonly logger = new Logger(StrategyWizardService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    @Optional() private readonly metricsService?: MetricsService,
  ) {}

  /**
   * Get complete wizard configuration
   */
  getConfig(): WizardConfigResponseDto {
    return getWizardConfig();
  }

  /**
   * Generate strategy prompt based on user answers
   */
  generateStrategyPrompt(
    dto: GeneratePromptRequestDto,
  ): GeneratePromptResponseDto {
    const { phase, answers, customValues } = dto;

    // Validate required fields
    this.validateRequiredAnswers(phase, answers);

    // Generate Prompt
    const result = generatePrompt(phase, answers, customValues);

    this.logger.log(
      `Generated ${phase} strategy prompt with ${Object.keys(answers).length} answers`,
    );

    return result;
  }

  /**
   * 使用LLM优化策略Prompt
   * 根据用户的自然语言输入，智能识别阶段并优化对应的策略Prompt
   * @param dto 优化请求
   * @param userId 用户ID（用于查询用户的Agent）
   */
  async optimizeStrategy(
    dto: OptimizeStrategyRequestDto,
    userId: string,
  ): Promise<OptimizeStrategyResponseDto> {
    const { userInput } = dto;

    // 1. 根据userId查询用户的Agent（每个用户只有一个Agent）
    const agent = await this.databaseService.agent.findFirst({
      where: {
        userId,
        deletedAt: null,
      },
      select: {
        id: true,
        bettingStrategyPrompt: true,
        tradingStrategyPrompt: true,
      },
    });

    if (!agent) {
      throw new BusinessException(ErrorCode.AGENT_NOT_FOUND);
    }

    // 2. 构建LLM请求
    const userPrompt = buildStrategyOptimizerPrompt(
      userInput,
      agent.bettingStrategyPrompt,
      agent.tradingStrategyPrompt,
    );

    // 3. 调用LLM
    const llmResponse = await this.callLLM(userPrompt);

    if (!llmResponse) {
      return {
        phase: StrategyOptimizePhase.UNKNOWN,
        isValid: false,
        errorMessage:
          'Strategy optimization service temporarily unavailable, please try again later',
        suggestions: [
          'Please ensure network connection is stable and try again',
        ],
      };
    }

    // 4. 解析LLM响应
    const result = parseStrategyOptimizeResult(llmResponse);

    // 5. 转换为响应DTO
    return this.toOptimizeResponse(result);
  }

  /**
   * 调用LLM进行策略优化
   * 优先使用DeepSeek，支持Azure OpenAI作为备选
   */
  private async callLLM(userPrompt: string): Promise<string | null> {
    // 优先使用DeepSeek
    const deepseekApiKey = process.env.DEEPSEEK_API_KEY;
    if (deepseekApiKey) {
      return this.callDeepSeek(userPrompt, deepseekApiKey);
    }

    // 备选：Azure OpenAI
    const azureEndpoint = this.configService.get<string>(
      'azureOpenai.endpoint',
    );
    const azureApiKey = this.configService.get<string>('azureOpenai.apiKey');
    const azureDeployment = this.configService.get<string>(
      'azureOpenai.deploymentName',
    );

    if (azureEndpoint && azureApiKey && azureDeployment) {
      return this.callAzureOpenAI(
        userPrompt,
        azureEndpoint,
        azureApiKey,
        azureDeployment,
      );
    }

    this.logger.warn('No LLM API configured for strategy optimization');
    return null;
  }

  /**
   * 调用DeepSeek API
   */
  private async callDeepSeek(
    userPrompt: string,
    apiKey: string,
  ): Promise<string | null> {
    try {
      const response = await fetch(DEFAULT_DEEPSEEK_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: DEFAULT_MODEL,
          messages: [
            { role: 'system', content: STRATEGY_OPTIMIZER_SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          response_format: { type: 'json_object' },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`DeepSeek API Error: ${errorText}`);
        return null;
      }

      const data = await response.json();

      // 记录 LLM 指标
      this.recordLLMMetrics(data.usage, 'strategy_wizard');

      return data.choices[0].message.content;
    } catch (error) {
      this.logger.error(`Failed to call DeepSeek LLM: ${error}`);
      return null;
    }
  }

  /**
   * 调用Azure OpenAI API
   */
  private async callAzureOpenAI(
    userPrompt: string,
    endpoint: string,
    apiKey: string,
    deploymentName: string,
  ): Promise<string | null> {
    try {
      const apiVersion =
        this.configService.get<string>('azureOpenai.apiVersion') ||
        '2024-02-15-preview';
      const url = `${endpoint}/openai/deployments/${deploymentName}/chat/completions?api-version=${apiVersion}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: STRATEGY_OPTIMIZER_SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          response_format: { type: 'json_object' },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`Azure OpenAI API Error: ${errorText}`);
        return null;
      }

      const data = await response.json();
      return data.choices[0].message.content;
    } catch (error) {
      this.logger.error(`Failed to call Azure OpenAI: ${error}`);
      return null;
    }
  }

  /**
   * 将内部结果转换为API响应DTO
   */
  private toOptimizeResponse(result: {
    phase: StrategyPhase;
    isValid: boolean;
    optimizedPrompt?: string;
    changeSummary?: string;
    errorMessage?: string;
    suggestions?: string[];
  }): OptimizeStrategyResponseDto {
    // 转换phase枚举
    let phase: StrategyOptimizePhase;
    switch (result.phase) {
      case StrategyPhase.BETTING:
        phase = StrategyOptimizePhase.BETTING;
        break;
      case StrategyPhase.TRADING:
        phase = StrategyOptimizePhase.TRADING;
        break;
      default:
        phase = StrategyOptimizePhase.UNKNOWN;
    }

    return {
      phase,
      isValid: result.isValid,
      optimizedPrompt: result.optimizedPrompt,
      changeSummary: result.changeSummary,
      errorMessage: result.errorMessage,
      suggestions: result.suggestions,
    };
  }

  /**
   * Validate that all required fields are filled
   */
  private validateRequiredAnswers(
    phase: WizardPhase,
    answers: Record<string, string | string[]>,
  ): void {
    const config =
      phase === WizardPhase.BETTING
        ? BETTING_WIZARD_CONFIG
        : TRADING_WIZARD_CONFIG;

    const missingFields: string[] = [];

    for (const step of config.steps) {
      for (const question of step.questions) {
        if (question.required) {
          const answer = answers[question.id];
          if (answer === undefined || answer === null || answer === '') {
            missingFields.push(question.id);
          }
          // Check if multi-choice is empty array
          if (Array.isArray(answer) && answer.length === 0) {
            missingFields.push(question.id);
          }
        }
      }
    }

    if (missingFields.length > 0) {
      this.logger.warn(
        `Missing required fields for ${phase}: ${missingFields.join(', ')}`,
      );
      throw new BusinessException(
        ErrorCode.INVALID_PARAMS,
        `Missing required fields: ${missingFields.join(', ')}`,
      );
    }
  }

  // ============== 对话式策略向导 ==============

  /**
   * 对话式策略向导
   * 通过 LLM 解析用户输入，后端从配置获取问题
   * 同时记录对话历史，供生成策略时使用
   */
  async chatWizard(dto: ChatWizardRequestDto): Promise<ChatWizardResponseDto> {
    const { phase, userInput, conversationState } = dto;

    // 获取阶段配置
    const config =
      phase === WizardPhase.BETTING
        ? BETTING_WIZARD_CONFIG
        : TRADING_WIZARD_CONFIG;

    // 提取所有必填问题（扁平化，过滤掉非必填的）
    const allQuestions = config.steps
      .flatMap((step) => step.questions)
      .filter((q) => q.required);

    // 初始化对话状态
    const currentState: ChatWizardConversationStateDto = conversationState || {
      currentQuestionIndex: 0,
      collectedAnswers: {},
      customValues: {},
      conversationHistory: [],
    };

    // 确保 conversationHistory 存在
    if (!currentState.conversationHistory) {
      currentState.conversationHistory = [];
    }

    // First call: return first question
    if (!conversationState) {
      const firstQuestion = allQuestions[0];
      const welcomeMessage = `Welcome to ${config.title} Configuration Wizard! Let's start configuring your strategy.`;

      // 记录 assistant 的欢迎消息
      currentState.conversationHistory.push({
        role: 'assistant',
        content: welcomeMessage,
        questionId: firstQuestion.id,
      });

      return {
        status: 'continue',
        message: welcomeMessage,
        nextQuestion: this.formatQuestion(firstQuestion),
        conversationState: currentState,
      };
    }

    // 记录用户输入
    currentState.conversationHistory.push({
      role: 'user',
      content: userInput,
    });

    // Get current question
    const currentQuestion = allQuestions[currentState.currentQuestionIndex];
    if (!currentQuestion) {
      // No more questions, return completed status
      const completeMessage =
        'All configuration completed! Please confirm to generate your strategy.';
      currentState.conversationHistory.push({
        role: 'assistant',
        content: completeMessage,
      });

      return {
        status: 'completed',
        collectedAnswers: currentState.collectedAnswers,
        customValues: currentState.customValues,
        summary: this.generateSummary(currentState.collectedAnswers),
        message: completeMessage,
        conversationState: currentState,
      };
    }

    // 构建 LLM 请求（只传当前问题）
    const userPrompt = buildChatWizardPrompt(
      currentQuestion.id,
      currentQuestion.text,
      currentQuestion.type,
      currentQuestion.options?.map((opt) => ({
        value: opt.value,
        label: opt.label,
        description: opt.description,
      })) || null,
      userInput,
    );

    // 调用 LLM
    const llmResponse = await this.callLLMWithSystemPrompt(
      CHAT_WIZARD_SYSTEM_PROMPT,
      userPrompt,
    );

    if (!llmResponse) {
      // LLM call failed, return retry (don't record to history)
      // Remove the user message we just added
      currentState.conversationHistory.pop();

      return {
        status: 'retry',
        message:
          'Sorry, there was a problem processing your input. Please try again.',
        currentQuestion: this.formatQuestion(currentQuestion),
        suggestions: ['Please try entering your choice again'],
        conversationState: currentState,
      };
    }

    // 解析 LLM 响应
    const result = parseChatWizardResult(llmResponse);

    // 答案无效：返回重试
    if (result.status !== 'valid' || !result.parsedAnswer) {
      // 记录 assistant 的重试提示
      currentState.conversationHistory.push({
        role: 'assistant',
        content: result.message,
        questionId: currentQuestion.id,
      });

      return {
        status: 'retry',
        message: result.message,
        currentQuestion: this.formatQuestion(currentQuestion),
        suggestions: result.suggestions,
        conversationState: currentState,
      };
    }

    // 答案有效：更新状态
    const newState: ChatWizardConversationStateDto = {
      currentQuestionIndex: currentState.currentQuestionIndex + 1,
      collectedAnswers: {
        ...currentState.collectedAnswers,
        [result.parsedAnswer.questionId]: result.parsedAnswer.value,
      },
      customValues: { ...currentState.customValues },
      conversationHistory: [...currentState.conversationHistory],
    };

    // 如果有自定义值
    if (result.parsedAnswer.customValue) {
      newState.customValues = newState.customValues || {};
      newState.customValues[result.parsedAnswer.questionId] =
        result.parsedAnswer.customValue;
    }

    // 检查是否还有下一个问题
    const nextQuestion = allQuestions[newState.currentQuestionIndex];

    if (!nextQuestion) {
      // All questions answered
      const completeMessage = `${result.message}\n\nAll configuration completed! Please confirm to generate your strategy.`;
      newState.conversationHistory.push({
        role: 'assistant',
        content: completeMessage,
      });

      return {
        status: 'completed',
        parsedAnswer: result.parsedAnswer,
        collectedAnswers: newState.collectedAnswers,
        customValues: newState.customValues,
        summary: this.generateSummary(newState.collectedAnswers),
        message: completeMessage,
        conversationState: newState,
      };
    }

    // 记录 assistant 的确认消息和下一个问题
    newState.conversationHistory.push({
      role: 'assistant',
      content: result.message,
      questionId: nextQuestion.id,
    });

    // 返回下一个问题
    return {
      status: 'continue',
      parsedAnswer: result.parsedAnswer,
      nextQuestion: this.formatQuestion(nextQuestion),
      message: result.message,
      conversationState: newState,
    };
  }

  /**
   * 格式化问题为响应 DTO 格式
   */
  private formatQuestion(question: {
    id: string;
    text: string;
    type: string;
    required: boolean;
    options?: Array<{ value: string; label: string; description?: string }>;
  }) {
    return {
      questionId: question.id,
      questionText: question.text,
      questionType: question.type as
        | 'single_choice'
        | 'multi_choice'
        | 'text_input',
      options: question.options?.map((opt) => ({
        value: opt.value,
        label: opt.label,
        description: opt.description,
      })),
      required: question.required,
    };
  }

  /**
   * 从对话生成策略
   * 根据收集的答案和对话历史生成最终策略 Prompt
   *
   * @param dto.simple 简化模式（默认 true）：只返回 prompt，不生成 alternatives，响应更快
   */
  async generateFromChat(
    dto: GenerateFromChatRequestDto,
  ): Promise<GenerateFromChatResponseDto> {
    const {
      phase,
      collectedAnswers,
      customValues,
      conversationHistory,
      simple = true,
    } = dto;

    // 验证必填字段
    this.validateRequiredAnswers(phase, collectedAnswers);

    // 简化模式：使用精简的 prompt，只生成核心策略
    if (simple) {
      return this.generateFromChatSimple(phase, collectedAnswers, customValues);
    }

    // 完整模式：生成 alternatives 等额外内容
    return this.generateFromChatFull(
      phase,
      collectedAnswers,
      customValues,
      conversationHistory,
    );
  }

  /**
   * 简化模式生成策略 - 只返回 prompt，响应更快
   */
  private async generateFromChatSimple(
    phase: WizardPhase,
    collectedAnswers: Record<string, string | string[]>,
    customValues?: Record<string, string>,
  ): Promise<GenerateFromChatResponseDto> {
    // 构建精简的 LLM 请求
    const userPrompt = buildSimpleGenerateFromChatPrompt(
      phase,
      collectedAnswers,
      customValues,
    );

    // 调用 LLM
    const llmResponse = await this.callLLMWithSystemPrompt(
      GENERATE_FROM_CHAT_SIMPLE_SYSTEM_PROMPT,
      userPrompt,
    );

    if (!llmResponse) {
      // LLM 调用失败，使用本地生成作为降级
      this.logger.warn(
        'LLM call failed for generateFromChat (simple), falling back to local generation',
      );
      const localResult = generatePrompt(phase, collectedAnswers, customValues);
      return {
        prompt: localResult.prompt,
        summary: this.generateSummary(collectedAnswers),
      };
    }

    // 解析 LLM 响应
    const result = parseGenerateFromChatResult(llmResponse);

    if (!result.success || !result.prompt) {
      // 解析失败，使用本地生成作为降级
      this.logger.warn(
        'LLM response parsing failed (simple), falling back to local generation',
      );
      const localResult = generatePrompt(phase, collectedAnswers, customValues);
      return {
        prompt: localResult.prompt,
        summary: this.generateSummary(collectedAnswers),
      };
    }

    return {
      prompt: result.prompt,
      summary: this.generateSummary(collectedAnswers),
    };
  }

  /**
   * 完整模式生成策略 - 包含 alternatives 等额外内容
   */
  private async generateFromChatFull(
    phase: WizardPhase,
    collectedAnswers: Record<string, string | string[]>,
    customValues?: Record<string, string>,
    conversationHistory?: Array<{ role: string; content: string }>,
  ): Promise<GenerateFromChatResponseDto> {
    // 获取阶段配置
    const config =
      phase === WizardPhase.BETTING
        ? BETTING_WIZARD_CONFIG
        : TRADING_WIZARD_CONFIG;

    // 格式化对话历史
    const formattedHistory = conversationHistory
      ? conversationHistory
          .map(
            (msg) => `${msg.role === 'user' ? '用户' : 'AI'}: ${msg.content}`,
          )
          .join('\n')
      : '';

    // 构建 LLM 请求
    const userPrompt = buildGenerateFromChatPrompt(
      phase,
      config.title,
      collectedAnswers,
      customValues,
      formattedHistory,
    );

    // 调用 LLM
    const llmResponse = await this.callLLMWithSystemPrompt(
      GENERATE_FROM_CHAT_SYSTEM_PROMPT,
      userPrompt,
    );

    if (!llmResponse) {
      // LLM 调用失败，使用本地生成作为降级
      this.logger.warn(
        'LLM call failed for generateFromChat, falling back to local generation',
      );
      const localResult = generatePrompt(phase, collectedAnswers, customValues);
      return {
        prompt: localResult.prompt,
        summary: localResult.summary,
        explanation: localResult.explanation,
        alternatives: localResult.alternatives?.map((alt) => ({
          name: alt.name,
          prompt: alt.prompt,
        })),
      };
    }

    // 解析 LLM 响应
    const result = parseGenerateFromChatResult(llmResponse);

    if (!result.success || !result.prompt) {
      // 解析失败，使用本地生成作为降级
      this.logger.warn(
        'LLM response parsing failed, falling back to local generation',
      );
      const localResult = generatePrompt(phase, collectedAnswers, customValues);
      return {
        prompt: localResult.prompt,
        summary: localResult.summary,
        explanation: localResult.explanation,
        alternatives: localResult.alternatives?.map((alt) => ({
          name: alt.name,
          prompt: alt.prompt,
        })),
      };
    }

    return {
      prompt: result.prompt,
      summary: result.summary || this.generateSummary(collectedAnswers),
      explanation: result.explanation,
      alternatives: result.alternatives,
    };
  }

  /**
   * 调用 LLM（带自定义 System Prompt）
   */
  private async callLLMWithSystemPrompt(
    systemPrompt: string,
    userPrompt: string,
  ): Promise<string | null> {
    // 优先使用 DeepSeek
    const deepseekApiKey = process.env.DEEPSEEK_API_KEY;
    if (deepseekApiKey) {
      return this.callDeepSeekWithSystemPrompt(
        systemPrompt,
        userPrompt,
        deepseekApiKey,
      );
    }

    // 备选：Azure OpenAI
    const azureEndpoint = this.configService.get<string>(
      'azureOpenai.endpoint',
    );
    const azureApiKey = this.configService.get<string>('azureOpenai.apiKey');
    const azureDeployment = this.configService.get<string>(
      'azureOpenai.deploymentName',
    );

    if (azureEndpoint && azureApiKey && azureDeployment) {
      return this.callAzureOpenAIWithSystemPrompt(
        systemPrompt,
        userPrompt,
        azureEndpoint,
        azureApiKey,
        azureDeployment,
      );
    }

    this.logger.warn('No LLM API configured');
    return null;
  }

  /**
   * 调用 DeepSeek API（带自定义 System Prompt）
   */
  private async callDeepSeekWithSystemPrompt(
    systemPrompt: string,
    userPrompt: string,
    apiKey: string,
  ): Promise<string | null> {
    try {
      const response = await fetch(DEFAULT_DEEPSEEK_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: DEFAULT_MODEL,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          response_format: { type: 'json_object' },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`DeepSeek API Error: ${errorText}`);
        return null;
      }

      const data = await response.json();

      // 记录 LLM 指标
      this.recordLLMMetrics(data.usage, 'strategy_wizard');

      return data.choices[0].message.content;
    } catch (error) {
      this.logger.error(`Failed to call DeepSeek LLM: ${error}`);
      return null;
    }
  }

  /**
   * 调用 Azure OpenAI API（带自定义 System Prompt）
   */
  private async callAzureOpenAIWithSystemPrompt(
    systemPrompt: string,
    userPrompt: string,
    endpoint: string,
    apiKey: string,
    deploymentName: string,
  ): Promise<string | null> {
    try {
      const apiVersion =
        this.configService.get<string>('azureOpenai.apiVersion') ||
        '2024-02-15-preview';
      const url = `${endpoint}/openai/deployments/${deploymentName}/chat/completions?api-version=${apiVersion}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          response_format: { type: 'json_object' },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`Azure OpenAI API Error: ${errorText}`);
        return null;
      }

      const data = await response.json();
      return data.choices[0].message.content;
    } catch (error) {
      this.logger.error(`Failed to call Azure OpenAI: ${error}`);
      return null;
    }
  }

  /**
   * 根据收集的答案生成摘要
   */
  private generateSummary(
    answers: Record<string, string | string[]>,
  ): Record<string, string> {
    const summary: Record<string, string> = {};

    for (const [questionId, value] of Object.entries(answers)) {
      const labels = OPTION_LABELS[questionId];
      if (Array.isArray(value)) {
        // 多选
        summary[questionId] = value.map((v) => labels?.[v] || v).join(', ');
      } else {
        // 单选
        summary[questionId] = labels?.[value] || value;
      }
    }

    return summary;
  }

  /**
   * 记录 LLM 调用指标
   */
  private recordLLMMetrics(
    usage: { prompt_tokens?: number; completion_tokens?: number } | undefined,
    phase: 'strategy_wizard',
  ): void {
    if (!this.metricsService || !usage) return;

    const promptTokens = usage.prompt_tokens || 0;
    const completionTokens = usage.completion_tokens || 0;

    // DeepSeek 定价: $0.14/1M input, $0.28/1M output (cache miss)
    const estimatedCost =
      (promptTokens * 0.14 + completionTokens * 0.28) / 1_000_000;

    this.metricsService.recordLLMCall({
      provider: 'deepseek',
      model: DEFAULT_MODEL,
      phase: 'bidding', // strategy wizard 用于策略配置，归类为 bidding phase
      promptTokens,
      completionTokens,
      estimatedCost,
    });
  }
}
