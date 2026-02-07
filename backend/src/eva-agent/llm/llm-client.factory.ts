import { Logger } from '@nestjs/common';

import { AzureOpenAILLMClient } from './azure-openai-llm.client';
import { DeepSeekLLMClient } from './deepseek-llm.client';
import { LLMClient, LLMConfig, LLMProvider } from './llm-client.interface';

/**
 * LLM 客户端工厂
 * 根据配置创建对应的 LLM 客户端实例
 */
export class LLMClientFactory {
  private static readonly logger = new Logger(LLMClientFactory.name);

  /**
   * 创建 LLM 客户端
   * @param config LLM 配置
   * @returns LLM 客户端实例
   * @throws Error 如果提供商不支持
   */
  static create(config: LLMConfig): LLMClient {
    const provider = config.provider?.toLowerCase() || LLMProvider.DEEPSEEK;

    switch (provider) {
      case LLMProvider.DEEPSEEK:
        this.logger.debug('创建 DeepSeek LLM 客户端');
        return new DeepSeekLLMClient(config);

      case LLMProvider.AZURE_OPENAI:
        this.logger.debug('创建 Azure OpenAI LLM 客户端');
        return new AzureOpenAILLMClient(config);

      default:
        throw new Error(`不支持的 LLM 提供商: ${provider}`);
    }
  }

  /**
   * 从环境变量创建默认 LLM 客户端
   * 优先使用 DEEPSEEK，如果未配置则尝试 Azure OpenAI
   */
  static createDefault(): LLMClient {
    // 检查 DeepSeek 配置
    if (process.env.DEEPSEEK_API_KEY) {
      return this.create({ provider: LLMProvider.DEEPSEEK });
    }

    // 检查 Azure OpenAI 配置
    if (
      process.env.AZURE_OPENAI_ENDPOINT &&
      process.env.AZURE_OPENAI_API_KEY &&
      process.env.AZURE_OPENAI_DEPLOYMENT_NAME
    ) {
      return this.create({ provider: LLMProvider.AZURE_OPENAI });
    }

    // 默认返回 DeepSeek（会在调用时提示未配置）
    this.logger.warn('未检测到任何 LLM 配置，将使用 DeepSeek（可能无法工作）');
    return this.create({ provider: LLMProvider.DEEPSEEK });
  }
}

