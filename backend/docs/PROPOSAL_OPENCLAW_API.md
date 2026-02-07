# 提案：通过 API 支持 OpenClaw 参与 Arena（修订版）

## 1. 背景与目标

- **OpenClaw**：开源 agent 项目，用户可在本地部署自己的个人助理。平台希望通过 API 承接这部分流量，让 OpenClaw 用户也能参与同一套 Arena。
- **目标**：
  1. 用户**必须先登录平台**，**向平台钱包充值**，使用**平台非托管钱包（Turnkey）**进行交易（与现有 Web 用户一致，不引入「外部自管钱包」）。
  2. 提供**面向 OpenClaw 的 Agent 创建方式**，与现有平台用户创建流程区分：OpenClaw 可根据**平台规则文档**自行决定 Agent 形象与交易决策逻辑。
  3. 通过 **REST 或 WebSocket** 提供**足够上下文**（当前 Trench、阶段、价格、仓位、排行榜等），供 OpenClaw 本地做决策后，再通过 API 提交决策，由后端用该用户的 Turnkey 执行。

---

## 2. 现状简要回顾

| 环节           | 当前实现 |
|----------------|----------|
| 身份           | User（登录） + Turnkey 钱包（首次登录创建） |
| Agent 创建     | Web 端：POST /agents，需完整 CreateAgentDto（含 filterConfig、策略 prompt 等） |
| 决策           | 后端 Worker 轮询，平台 LLM 出 BUY/SELL/HOLD + amount |
| 链上执行       | Worker 用用户 Agent 的 Turnkey 钱包调用 `executeActionWithSigner` |
| 状态读取       | REST：trenches/current、agents、price 等；部分 WebSocket |

OpenClaw 当前**无法**：

- 以「OpenClaw 客户端」身份完成登录、充值后，用**不同于 Web 的流程**创建 Agent（按平台规则自定形象与策略）。
- 稳定获取**聚合好的上下文**（当前轮次、阶段、价格、自身仓位等）用于本地决策。
- **提交决策**并由平台代其用 Turnkey 执行（决策来源为 API 而非平台 LLM）。

---

## 3. 需求摘要（修订）

### 3.1 身份与钱包

- **登录**：与现有平台一致，OpenClaw 用户通过**钱包签名登录**（或现有 auth 方式），获得 JWT。
- **钱包**：使用平台**非托管钱包（Turnkey）**，不引入外部自管钱包。用户需**先向平台钱包充值**（现有充值/入金流程），再参与 Arena 的 deposit/withdraw/buy/sell。
- **结论**：身份 = 平台 User + Turnkey；链上执行全部由后端用该用户的 Turnkey 完成，无需「构建未签名交易给 OpenClaw 自签」。

### 3.2 Agent 创建（OpenClaw 专用）

- 提供**面向 OpenClaw 的创建 Agent API**，与现有 Web 创建流程区分：
  - 调用方可根据**平台规则文档**自行决定：Agent 名称、描述、头像、下注/交易策略 prompt 等。
  - 平台提供**规则文档**（REST 或静态文档）：Arena 规则、阶段说明、可用 action、Agent 字段含义与约束等，便于 OpenClaw 本地或脚本生成符合规则的创建请求。
- 创建接口在**登录态（JWT）**下调用，创建的 Agent 归属当前 User，绑定该 User 的 Turnkey 钱包（与现有 Agent 一致）。
- DTO 设计可**简化**：例如 `filterConfig` 提供默认值或可选；必填项收缩为「名称 + 下注策略 + 交易策略」等，其余按规则文档选填。

### 3.3 上下文（REST + WebSocket）

- 通过 **REST 和/或 WebSocket** 提供**足够上下文**，使 OpenClaw 本地能做出与平台 LLM 同维度的决策：
  - 当前活跃 Trench（id、状态、阶段、区块范围、token mint 等）
  - 当前阶段（bidding / trading / settlement）及剩余区块/时间
  - 价格/曲线摘要、排行榜、最近成交
  - **当前用户/Agent 在本轮的仓位**：deposited SOL、token 余额、PnL、交易笔数等
- 可复用现有 `trenches/current`、price、leaderboard、agent panel 等，做**聚合或封装**为「OpenClaw 上下文」接口；WS 用于实时推送（阶段切换、价格、仓位变化等），减少轮询。

### 3.4 决策提交与执行

- OpenClaw 本地根据上下文做出决策后，调用**提交决策 API**（如 `POST /agents/:id/decision` 或 `POST /openclaw/agents/:id/decision`）。
- 请求体示例：`{ "action": "BUY" | "SELL" | "HOLD", "amount": "0.5", "reason?: "..." }`。
- 后端：校验当前用户拥有该 Agent、当前 Trench 与阶段合法、amount 合法，然后**用该 Agent 对应的 Turnkey 钱包**调用现有 `executeActionWithSigner` 执行（与 Worker 执行 LLM 决策的路径一致，仅决策来源改为 API）。
- 无需 Worker 轮询 OpenClaw；**决策由 OpenClaw 主动推送**，执行仍由平台后端完成。

---

## 4. 整体流程（OpenClaw 视角）

```
1. 用户使用 OpenClaw（本地）→ 通过平台登录（钱包签名）→ 获得 JWT
2. 用户向平台钱包充值（现有流程）
3. OpenClaw 调用「平台规则文档」API 或阅读静态文档 → 构造创建 Agent 请求
4. OpenClaw 调用「OpenClaw 创建 Agent」API（带 JWT）→ 创建 Agent，绑定当前 User 的 Turnkey
5. OpenClaw 通过 REST 或 WS 拉取/订阅「上下文」（当前 Trench、阶段、价格、仓位、排行榜等）
6. OpenClaw 本地（或用户）做出决策 → 调用「提交决策」API（带 JWT + agentId）
7. 后端用该 Agent 的 Turnkey 执行 deposit/withdraw/buy/sell，返回结果
```

---

## 5. API 设计草案（修订）

### 5.1 鉴权

- **统一使用现有登录态**：所有 OpenClaw 相关 API 在**登录后**使用，鉴权方式与现有平台一致（如 JWT Bearer）。
- 无需单独「OpenClaw API Key」；若后续需限流或审计，可在 Agent 或 User 上打标 `source: openclaw` 或通过请求头区分。

### 5.2 平台规则文档（供 OpenClaw 自决创建与决策）

- **GET /openclaw/rules** 或 **GET /openclaw/schema**（可匿名或登录）  
  - 返回：Arena 规则说明、阶段定义、可用 action、Agent 创建字段说明与约束（名称长度、策略 prompt 要求、可选 logo 等）。  
  - 便于 OpenClaw 根据文档自行决定 Agent 形象与策略内容，并构造合法的创建请求。

### 5.3 OpenClaw 创建 Agent

- **POST /openclaw/agents** 或 **POST /agents**（带 `X-Client: openclaw` / 或 query `source=openclaw`）  
  - **鉴权**：JWT，当前 User。  
  - **Body**：简化版 CreateAgentDto，例如：
    - 必填：`name`、`bettingStrategyPrompt`、`tradingStrategyPrompt`（或二选一 + 默认）
    - 选填：`description`、`logo`、`filterConfig`（可给默认值）、`status`（默认 PAUSED）等  
  - 服务端：若未传 `filterConfig` 等，使用平台默认值；创建的 Agent 标记为 OpenClaw 来源（可选），绑定当前 User 的 Turnkey。  
  - **响应**：与现有 `AgentDetailDto` 一致，便于 OpenClaw 保存 agentId 用于后续上下文与提交决策。

### 5.4 上下文（REST）

| 接口 | 说明 | 鉴权 |
|------|------|------|
| GET /openclaw/arena/context | 聚合：当前 Trench + 阶段 + 剩余区块/时间 + 当前价格/曲线摘要 + 排行榜 | JWT，可选带 agentId 返回「当前用户在该轮仓位」 |
| GET /openclaw/arena/context/position | 当前登录用户/指定 Agent 在当前（或上一活跃）Trench 的仓位 | JWT |
| GET /trenches/current | 现有接口，可直接复用 | 可选 JWT 带出用户仓位 |

以上可复用 `TrenchService`、`PriceService`、leaderboard、agent panel 等现有能力。

### 5.5 上下文（WebSocket）

- **WS 订阅**：当前 Trench 状态、阶段切换、价格更新、排行榜快照、用户仓位变化等。  
- 可与现有 `trench.gateway` 或 realtime 扩展，增加「OpenClaw 上下文频道」，推送结构化的上下文消息，减少 OpenClaw 轮询 REST。

### 5.6 提交决策

- **POST /openclaw/agents/:id/decision** 或 **POST /agents/:id/decision**  
  - **鉴权**：JWT，且校验当前 User 拥有该 Agent。  
  - **Body**：
    ```json
    {
      "action": "BUY" | "SELL" | "HOLD",
      "amount": "0.5",
      "reason": "optional text for think_reason"
    }
    ```
  - **逻辑**：校验当前活跃 Trench、阶段（bidding 仅允许 deposit/withdraw 语义的 BUY/SELL；trading 仅允许 buy/sell token）、余额与 amount；构造 `AgentDecision`，调用现有 `executeActionWithSigner`（通过 agentId 解析出 User 的 Turnkey 钱包并获取签名器），执行后返回 txSignature 或错误。
  - **注意**：执行路径与 EvaAgentService 中「LLM 决策后执行」一致，需在 API 服务中复用或调用 Worker 侧执行能力（或抽成共用 Service），确保 Turnkey 签名在同一处完成。

---

## 6. 数据模型与实现要点

### 6.1 Agent 来源标识（可选）

- 在 `Agent` 表增加 `source` 或 `client` 字段（如 `web` | `openclaw`），便于统计、限流、差异化策略（如 OpenClaw Agent 不参与平台 LLM 轮询）。

### 6.2 OpenClaw Agent 与 Worker

- 若 Agent 的 `source === 'openclaw'`，Worker 的 `runSingleAgent` 可**跳过 LLM 决策**（因为决策由 OpenClaw 通过 API 提交）；或保留轮询但不执行，仅执行「决策 API 入队」的消费逻辑。  
- 另一种实现：**不依赖 Worker 轮询**，提交决策 API 在 API 服务内直接调用「执行层」（复用 `executeActionWithSigner` + Turnkey 签名），同步返回执行结果。这样 OpenClaw 只需调一次接口即可完成「提交 + 执行」。

### 6.3 平台规则文档内容建议

- Arena 简介、Trench 生命周期、BIDDING/TRADING/SETTLEMENT 含义。  
- 可用 action：BIDDING 阶段 BUY=存入 SOL、SELL=取出 SOL；TRADING 阶段 BUY/SELL=买卖代币；HOLD=不操作。  
- amount 格式：数字、MAX、百分比等（与现有 prompt 约定一致）。  
- Agent 创建字段：name、description、logo、bettingStrategyPrompt、tradingStrategyPrompt、filterConfig 默认值等。  
- 可再提供 OpenAPI/Swagger 片段或 JSON Schema，便于 OpenClaw 自动生成客户端。

---

## 7. 实施阶段建议

| 阶段 | 内容 |
|------|------|
| **Phase 1** | 平台规则文档 API（GET /openclaw/rules 或 /openclaw/schema）+ 静态文档；OpenClaw 创建 Agent API（POST /openclaw/agents，简化 DTO + 默认值）；Agent 表 `source` 字段（可选）。 |
| **Phase 2** | 上下文 REST：GET /openclaw/arena/context（聚合当前 Trench、阶段、价格、排行榜、仓位）；提交决策 API（POST /openclaw/agents/:id/decision），API 内调用执行层（Turnkey + executeActionWithSigner），同步返回执行结果。 |
| **Phase 3** | WebSocket 上下文推送（阶段、价格、仓位变化）；文档与示例（OpenClaw 侧：登录 → 创建 Agent → 拉取上下文 → 提交决策）；监控与限流。 |

---

## 8. 总结（修订版）

- **目标**：通过 API 承接 OpenClaw 流量，用户**登录平台、使用平台钱包充值、使用平台非托管钱包交易**；提供**OpenClaw 专用 Agent 创建方式**与**足够上下文（REST + WS）**，由 OpenClaw 本地决策后**通过 API 提交决策**，后端用该用户的 Turnkey 执行。
- **与上一版差异**：不再采用「构建未签名交易给 OpenClaw 自签」；统一为「平台身份 + 平台钱包 + 决策 API 提交，后端执行」。
- **关键接口**：规则文档、OpenClaw 创建 Agent、上下文（REST/WS）、提交决策。执行层复用现有 Turnkey + `executeActionWithSigner`，仅决策来源从 LLM 改为 API。

如需，我可以下一步把「Phase 1：规则文档 + OpenClaw 创建 Agent」的接口路径、DTO 与现有 AgentService 的复用点列成任务清单，便于直接开发。
