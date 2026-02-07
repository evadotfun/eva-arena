export const DEFAULT_TOTAL_SUPPLY = 1000_000_000;

export const REDIS_KEY = {
  AUTH_TOKEN: (userId: string) => `auth:token:${userId}`,
  // Trench token price cache (1 hour TTL)
  TRENCH_TOKEN_PRICE: (trenchId: number) => `trench:token_price:${trenchId}`,
  // Agent creation lock (prevent concurrent creation for the same user)
  AGENT_CREATE_LOCK: (userId: string) => `agent:create:${userId}`,
};

/**
 * Redis Pub/Sub 频道
 */
export const REDIS_CHANNEL = {
  // Agent 刷新通知频道 (API 服务发布，Worker 服务订阅)
  AGENT_REFRESH: 'eva:agent:refresh',
};

export * from './error-code.constant';
export * from './agent-logos.constant';
export * from './usdc';
