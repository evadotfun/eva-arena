/**
 * Worker Entry Points
 *
 * 本项目包含以下独立的 Worker 进程：
 *
 * 1. Agent Worker (agent/)
 *    - 入口: worker/agent/agent.ts
 *    - 功能: AI 交易代理、LLM 决策执行
 *    - 启动: pnpm worker-agent:dev | pnpm worker-agent:prod
 *
 * 2. Events Stream Worker (events-stream/)
 *    - 入口: worker/events-stream/events-stream.ts
 *    - 功能: WebSocket 实时事件流订阅
 *    - 启动: pnpm worker-stream:dev | pnpm worker-stream:prod
 *
 * 3. Events Scanner Worker (events-scanner/)
 *    - 入口: worker/events-scanner/events-scanner.ts
 *    - 功能: 链上事件扫描兜底
 *    - 启动: pnpm worker-scanner:dev | pnpm worker-scanner:prod
 */

export { AgentWorkerModule } from './agent/agent.module';
