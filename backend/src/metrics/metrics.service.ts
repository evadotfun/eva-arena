import { Injectable } from '@nestjs/common';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import { Counter, Histogram } from 'prom-client';

/**
 * LLM 调用记录参数
 */
export interface LLMCallParams {
  provider: string;
  model: string;
  phase: 'bidding' | 'trading' | 'settlement';
  promptTokens: number;
  completionTokens: number;
  estimatedCost: number;
}

/**
 * Turnkey 调用记录参数
 */
export interface TurnkeyCallParams {
  operation: 'createWallet' | 'signTransaction' | 'signRawPayload';
  success: boolean;
  durationSeconds: number;
}

/**
 * RPC 调用记录参数
 */
export interface RpcCallParams {
  method: string;
  module: 'agent' | 'stream' | 'scanner' | 'indexer' | 'api';
  durationSeconds: number;
}

/**
 * RPC 错误记录参数
 */
export interface RpcErrorParams {
  method: string;
  module: 'agent' | 'stream' | 'scanner' | 'indexer' | 'api';
  errorType: 'timeout' | 'connection' | 'rpc_error' | 'unknown';
}

/**
 * Metrics 服务
 *
 * 提供统一的指标记录接口，供各模块调用
 */
@Injectable()
export class MetricsService {
  constructor(
    // API 指标
    @InjectMetric('eva_api_request_total')
    private readonly apiRequestTotal: Counter<string>,
    @InjectMetric('eva_api_request_duration_seconds')
    private readonly apiRequestDuration: Histogram<string>,

    // LLM 指标
    @InjectMetric('eva_llm_call_total')
    private readonly llmCallTotal: Counter<string>,
    @InjectMetric('eva_llm_tokens_total')
    private readonly llmTokensTotal: Counter<string>,
    @InjectMetric('eva_llm_cost_usd_total')
    private readonly llmCostTotal: Counter<string>,

    // Turnkey 指标
    @InjectMetric('eva_turnkey_call_total')
    private readonly turnkeyCallTotal: Counter<string>,
    @InjectMetric('eva_turnkey_call_duration_seconds')
    private readonly turnkeyCallDuration: Histogram<string>,

    // RPC 指标
    @InjectMetric('eva_rpc_call_total')
    private readonly rpcCallTotal: Counter<string>,
    @InjectMetric('eva_rpc_call_duration_seconds')
    private readonly rpcCallDuration: Histogram<string>,
    @InjectMetric('eva_rpc_error_total')
    private readonly rpcErrorTotal: Counter<string>,
  ) {}

  // ==================== API 指标 ====================

  /**
   * 记录 API 请求
   */
  recordApiRequest(
    method: string,
    route: string,
    statusCode: number,
    durationSeconds: number,
  ): void {
    this.apiRequestTotal.inc({
      method,
      route,
      status_code: statusCode.toString(),
    });
    this.apiRequestDuration.observe({ method, route }, durationSeconds);
  }

  // ==================== LLM 指标 ====================

  /**
   * 记录 LLM 调用
   */
  recordLLMCall(params: LLMCallParams): void {
    const {
      provider,
      model,
      phase,
      promptTokens,
      completionTokens,
      estimatedCost,
    } = params;

    // 调用次数
    this.llmCallTotal.inc({ provider, model, phase });

    // Token 使用量
    this.llmTokensTotal.inc({ provider, type: 'prompt' }, promptTokens);
    this.llmTokensTotal.inc({ provider, type: 'completion' }, completionTokens);

    // 成本
    this.llmCostTotal.inc({ provider }, estimatedCost);
  }

  // ==================== Turnkey 指标 ====================

  /**
   * 记录 Turnkey 调用
   */
  recordTurnkeyCall(params: TurnkeyCallParams): void {
    const { operation, success, durationSeconds } = params;

    this.turnkeyCallTotal.inc({
      operation,
      success: success.toString(),
    });
    this.turnkeyCallDuration.observe({ operation }, durationSeconds);
  }

  // ==================== RPC 指标 ====================

  /**
   * 记录 RPC 调用
   */
  recordRpcCall(params: RpcCallParams): void {
    const { method, module, durationSeconds } = params;

    this.rpcCallTotal.inc({ method, module });
    this.rpcCallDuration.observe({ method, module }, durationSeconds);
  }

  /**
   * 记录 RPC 错误
   */
  recordRpcError(params: RpcErrorParams): void {
    const { method, module, errorType } = params;

    this.rpcErrorTotal.inc({ method, module, error_type: errorType });
  }
}
