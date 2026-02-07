import {
  makeCounterProvider,
  makeHistogramProvider,
} from '@willsoto/nestjs-prometheus';

// ==================== API 指标 ====================

/**
 * API 请求总数
 * 标签：method, route, status_code
 */
export const apiRequestTotalProvider = makeCounterProvider({
  name: 'eva_api_request_total',
  help: 'Total number of API requests',
  labelNames: ['method', 'route', 'status_code'],
});

/**
 * API 请求延迟（秒）
 * 标签：method, route
 * 桶：5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s
 */
export const apiRequestDurationProvider = makeHistogramProvider({
  name: 'eva_api_request_duration_seconds',
  help: 'API request duration in seconds',
  labelNames: ['method', 'route'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
});

// ==================== LLM 指标 ====================

/**
 * LLM 调用总数
 * 标签：provider, model, phase
 */
export const llmCallTotalProvider = makeCounterProvider({
  name: 'eva_llm_call_total',
  help: 'Total number of LLM API calls',
  labelNames: ['provider', 'model', 'phase'],
});

/**
 * LLM Token 使用量
 * 标签：provider, type (prompt/completion)
 */
export const llmTokensTotalProvider = makeCounterProvider({
  name: 'eva_llm_tokens_total',
  help: 'Total number of LLM tokens used',
  labelNames: ['provider', 'type'],
});

/**
 * LLM 成本（美元）
 * 标签：provider
 */
export const llmCostTotalProvider = makeCounterProvider({
  name: 'eva_llm_cost_usd_total',
  help: 'Total estimated LLM cost in USD',
  labelNames: ['provider'],
});

// ==================== Turnkey 指标 ====================

/**
 * Turnkey 调用总数
 * 标签：operation, success
 */
export const turnkeyCallTotalProvider = makeCounterProvider({
  name: 'eva_turnkey_call_total',
  help: 'Total number of Turnkey API calls',
  labelNames: ['operation', 'success'],
});

/**
 * Turnkey 调用延迟（秒）
 * 标签：operation
 */
export const turnkeyCallDurationProvider = makeHistogramProvider({
  name: 'eva_turnkey_call_duration_seconds',
  help: 'Turnkey API call duration in seconds',
  labelNames: ['operation'],
  buckets: [0.1, 0.25, 0.5, 1, 2.5, 5, 10],
});

// ==================== RPC 指标 ====================

/**
 * RPC 调用总数
 * 标签：method, module
 */
export const rpcCallTotalProvider = makeCounterProvider({
  name: 'eva_rpc_call_total',
  help: 'Total number of Solana RPC calls',
  labelNames: ['method', 'module'],
});

/**
 * RPC 调用延迟（秒）
 * 标签：method, module
 */
export const rpcCallDurationProvider = makeHistogramProvider({
  name: 'eva_rpc_call_duration_seconds',
  help: 'Solana RPC call duration in seconds',
  labelNames: ['method', 'module'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
});

/**
 * RPC 错误总数
 * 标签：method, module, error_type
 */
export const rpcErrorTotalProvider = makeCounterProvider({
  name: 'eva_rpc_error_total',
  help: 'Total number of Solana RPC errors',
  labelNames: ['method', 'module', 'error_type'],
});
