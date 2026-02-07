import { AgentDecision } from '../types';

/**
 * LLM 提供商枚举
 */
export enum LLMProvider {
  DEEPSEEK = 'deepseek',
  AZURE_OPENAI = 'azure-openai',
}

/**
 * LLM 配置接口
 */
export interface LLMConfig {
  provider: LLMProvider | string;
  model?: string;
  apiKey?: string;
  apiEndpoint?: string;
  temperature?: number;
  maxTokens?: number;
  // Azure OpenAI 特有参数
  deploymentName?: string;
  apiVersion?: string;
}

/**
 * Token 使用统计
 */
export interface TokenUsage {
  promptTokens: number; // 输入 token 数
  completionTokens: number; // 输出 token 数
  totalTokens: number; // 总 token 数
}

/**
 * LLM 完整响应（包含元数据）
 */
export interface LLMResponse {
  decision: AgentDecision | null; // 解析后的决策
  rawResponse: string | null; // 原始 LLM 响应 JSON
  tokenUsage: TokenUsage; // Token 使用统计
}

/**
 * LLM 客户端接口
 * 所有 LLM 实现都必须实现此接口
 */
export interface LLMClient {
  /**
   * 获取 Agent 决策
   * @param prompt 提示词
   * @returns AgentDecision 或 null（如果调用失败）
   * @deprecated 请使用 getDecisionWithMeta 获取完整响应
   */
  getDecision(prompt: string): Promise<AgentDecision | null>;

  /**
   * 获取 Agent 决策（包含元数据）
   * @param prompt 提示词
   * @returns LLMResponse 包含决策、原始响应和 token 使用统计
   */
  getDecisionWithMeta(prompt: string): Promise<LLMResponse>;
}
