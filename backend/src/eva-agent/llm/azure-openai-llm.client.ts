import { Logger } from '@nestjs/common';

import { AgentDecision } from '../types';
import { LLMClient, LLMConfig, LLMResponse, TokenUsage } from './llm-client.interface';

const DEFAULT_API_VERSION = '2024-02-15-preview';

/**
 * Azure OpenAI LLM 客户端实现
 *
 * Azure OpenAI API 格式:
 * POST https://{endpoint}/openai/deployments/{deployment-id}/chat/completions?api-version={api-version}
 */
export class AzureOpenAILLMClient implements LLMClient {
  private readonly logger = new Logger(AzureOpenAILLMClient.name);
  private readonly endpoint: string;
  private readonly apiKey: string;
  private readonly deploymentName: string;
  private readonly apiVersion: string;
  private readonly temperature: number;

  constructor(config: LLMConfig) {
    this.endpoint =
      config.apiEndpoint || process.env.AZURE_OPENAI_ENDPOINT || '';
    this.apiKey = config.apiKey || process.env.AZURE_OPENAI_API_KEY || '';
    this.deploymentName =
      config.deploymentName || process.env.AZURE_OPENAI_DEPLOYMENT_NAME || '';
    this.apiVersion =
      config.apiVersion ||
      process.env.AZURE_OPENAI_API_VERSION ||
      DEFAULT_API_VERSION;
    this.temperature = config.temperature ?? 0.3;
  }

  private buildApiUrl(): string {
    // 移除末尾斜杠
    const baseEndpoint = this.endpoint.replace(/\/$/, '');
    return `${baseEndpoint}/openai/deployments/${this.deploymentName}/chat/completions?api-version=${this.apiVersion}`;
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

    if (!this.endpoint || !this.apiKey || !this.deploymentName) {
      this.logger.warn(
        'Azure OpenAI 配置不完整 (需要 endpoint, apiKey, deploymentName)，跳过 LLM 调用',
      );
      return emptyResponse;
    }

    try {
      const apiUrl = this.buildApiUrl();

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': this.apiKey,
        },
        body: JSON.stringify({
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
        this.logger.error(`Azure OpenAI API Error: ${errorText}`);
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
      this.logger.error(`Failed to call Azure OpenAI LLM: ${error}`);
      return emptyResponse;
    }
  }
}

