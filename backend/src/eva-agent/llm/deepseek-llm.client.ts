import { Logger } from '@nestjs/common';

import { AgentDecision } from '../types';
import {
  LLMClient,
  LLMConfig,
  LLMResponse,
  TokenUsage,
} from './llm-client.interface';

const DEFAULT_DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';
const DEFAULT_MODEL = 'deepseek-chat';

/**
 * DeepSeek LLM 客户端实现
 */
export class DeepSeekLLMClient implements LLMClient {
  private readonly logger = new Logger(DeepSeekLLMClient.name);
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly model: string;
  private readonly temperature: number;

  constructor(config: LLMConfig) {
    this.apiKey = config.apiKey || process.env.DEEPSEEK_API_KEY || '';
    this.apiUrl = config.apiEndpoint || DEFAULT_DEEPSEEK_API_URL;
    this.model = config.model || DEFAULT_MODEL;
    this.temperature = config.temperature ?? 0.3;
  }

  /**
   * @deprecated 请使用 getDecisionWithMeta 获取完整响应
   */
  async getDecision(prompt: string): Promise<AgentDecision | null> {
    const response = await this.getDecisionWithMeta(prompt);
    return response.decision;
  }

  async getDecisionWithMeta(prompt: string): Promise<LLMResponse> {
    const emptyResponse: LLMResponse = {
      decision: null,
      rawResponse: null,
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };

    if (!this.apiKey) {
      this.logger.warn('DeepSeek API Key 未配置，跳过 LLM 调用');
      return emptyResponse;
    }

    try {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            {
              role: 'system',
              content:
                'You are a JSON-only response bot. Output ONLY valid JSON.',
            },
            { role: 'user', content: prompt },
          ],
          temperature: this.temperature,
          response_format: { type: 'json_object' },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`DeepSeek API Error: ${errorText}`);
        return emptyResponse;
      }

      const data = await response.json();
      const content = data.choices[0].message.content;

      // 提取 token usage
      const tokenUsage: TokenUsage = {
        promptTokens: data.usage?.prompt_tokens || 0,
        completionTokens: data.usage?.completion_tokens || 0,
        totalTokens: data.usage?.total_tokens || 0,
      };

      // 解析决策
      let decision: AgentDecision | null = null;
      try {
        decision = JSON.parse(content) as AgentDecision;
      } catch (parseError) {
        this.logger.error(`Failed to parse LLM response: ${parseError}`);
      }

      return {
        decision,
        rawResponse: content,
        tokenUsage,
      };
    } catch (error) {
      this.logger.error(`Failed to call DeepSeek LLM: ${error}`);
      return emptyResponse;
    }
  }
}
