# Wallet Stream Service

实时监听用户 Turnkey 钱包的充值和提现交易。

## 架构

```
┌──────────────────┐  ┌──────────────────┐
│  wallet-stream   │  │  wallet-scanner  │
│  (WebSocket)     │  │  (Polling backup)│
│  accountSubscribe│  │  30s interval    │
└────────┬─────────┘  └────────┬─────────┘
         │                      │
         ▼                      ▼
┌──────────────────────────────────────────┐
│              共享处理逻辑                  │
│  1. Redis 去重检查: wallet:solved_sig:*   │
│  2. 解析交易 (充值/提现)                   │
│  3. 写入 UserWalletTransaction            │
│  4. 更新用户统计                          │
│  5. Redis 标记 TTL 300s                   │
└──────────────────────────────────────────┘
```

## 工作原理

### Wallet Stream (实时)
1. 启动时加载所有用户的 `turnkeyAddress`
2. 对每个地址创建 `accountSubscribe` 订阅
3. 收到余额变更时：
   - 获取最近 5 条交易
   - 检查 Redis 过滤已处理的
   - 解析并处理新交易
   - 标记到 Redis

### Wallet Scanner (兜底)
1. 每 30 秒轮询一次
2. 对每个用户钱包：
   - 先检查 Redis 过滤
   - 再检查数据库去重
   - 处理新交易
   - 标记到 Redis

## 启动命令

```bash
# 开发模式
pnpm worker-wallet-stream:dev

# 生产模式
pnpm worker-wallet-stream:prod
```

## 配置

使用现有的环境变量：

```env
# WebSocket RPC URL
SOLANA_WS_ENDPOINT=wss://api.devnet.solana.com

# 或者从 RPC URL 自动推导
SOLANA_RPC_ENDPOINT=https://api.devnet.solana.com
```

## 去重机制

### Redis Key
- 前缀: `wallet:solved_sig:`
- TTL: 300 秒 (5 分钟)
- 格式: `wallet:solved_sig:{signature}`

### 数据库
- `UserWalletTransaction.signature` 唯一约束

## 动态订阅

当新用户创建 Turnkey 钱包时，`AuthService` 会发送 `user.wallet.created` 事件，
`WalletStreamService` 监听此事件并动态添加订阅。

## RPC 使用量说明

### accountSubscribe 的限制

`accountSubscribe` 只能通知余额变化，不包含交易详情。
所以收到通知后仍需要调用：
- `getSignaturesForAddress` (1 次)
- `getParsedTransaction` (0-3 次)

### 与纯轮询对比

| 场景 | 纯轮询 (30s) | Stream + 兜底 |
|------|-------------|---------------|
| 100 用户无交易 | 100 calls / 30s | **0 calls** ✅ |
| 1小时无交易 | 12,000 calls | **0 calls** ✅ |
| 有交易时 | 延迟最多 30s | **实时** ✅ |

**主要节省在"空轮询"场景** - 大部分时间钱包没有交易。

## 扩展性注意事项

### 订阅数量限制

当前使用 `accountSubscribe` 为每个钱包创建订阅。
不同 RPC 提供商有不同限制：

| 提供商 | 限制 |
|--------|------|
| 公共 RPC | ~50 |
| Helius Free | 100 |
| QuickNode | 100-500 |
| Triton | 100-1000 |

### 超限解决方案

1. **Helius Webhooks** (推荐大规模)
   - 支持 10 万地址 / webhook
   - 直接推送交易详情，0 RPC 调用
   - 每次事件 1 credit

2. **多 WebSocket 连接**
   - 每 100 个钱包一个连接
   - 需要连接池管理

3. **降级为纯 Scanner 模式**
   - 关闭 Stream，只用 30s 轮询
   - 牺牲实时性换取稳定性
