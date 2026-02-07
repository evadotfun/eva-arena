# EVA WebSocket 测试工具

## 概述

本目录包含 WebSocket 测试工具，用于测试和调试 EVA Arena 的实时数据推送功能。

## 文件说明

| 文件 | 说明 |
|------|------|
| `ws-client.ts` | WebSocket 客户端，连接本地 API 服务器接收事件 |
| `ws-client-test.ts` | WebSocket 客户端，连接测试环境服务器 |
| `ws-mock-events.ts` | Mock 事件发布器，通过 Redis 发布模拟事件 |
| `ws-mock-server.ts` | 独立 Mock 服务器 (可选) |

## 快速开始

### 1. 推荐方式：通过 Redis 发布 Mock 事件

```bash
# 前置条件: Redis 和 API 服务运行中
pnpm start:dev

# 终端 1: 启动客户端连接 API 服务器
pnpm ws:client

# 终端 2: 发布 mock 事件到 Redis
pnpm ws:mock
```

**工作原理**:
```
ws-mock-events.ts → Redis Pub/Sub → API Server → WebSocket → ws-client.ts
```

这与生产环境的事件流程一致：
```
eva-event-handlers.ts → eva-event-emitter.ts → Redis → API → WebSocket → Frontend
```

### 2. 指定 Trench ID

```bash
pnpm ws:mock --trench 74
```

### 3. 连接测试环境

```bash
# 连接测试环境服务器 (自动订阅当前 trench)
pnpm ws:client:test
```

测试环境地址: `wss://eva-backend-production-e089.up.railway.app`

### 4. 连接自定义服务器

```bash
pnpm ws:client --url http://your-server.com
```

### 5. 独立 Mock 服务器 (可选)

如果不想启动完整的 API 服务，可以使用独立的 Mock 服务器：

```bash
# 终端 1: 启动独立 Mock 服务器 (端口 8081)
pnpm ws:mock-server

# 终端 2: 连接 Mock 服务器
pnpm ws:client --mock
```

## WebSocket 事件说明

### 连接与订阅

**Namespace**: `/trench`

**订阅事件**:
```typescript
// 客户端发送
socket.emit('subscribeTrench', { trenchId: 1 }, (response) => {
  console.log(response); // { success: true, trenchId: 1 }
});

// 取消订阅
socket.emit('unsubscribeTrench', { trenchId: 1 });
```

### 服务端推送事件

#### 1. `trenchUpdate` - Trench 状态更新

实时推送 Trench 状态变化（增量更新，只包含变化的字段）。

```typescript
interface TrenchUpdateEventDto {
  trenchId: number;
  trenchPda: string;
  status?: string;              // 状态: BIDDING | TRADING | ENDED
  realSolReserves?: string;     // 实际 SOL 储备 (lamports)
  prizePoolReserves?: string;   // 奖池储备 (lamports)
  activeAgentsCount?: number;   // 活跃 Agent 数量
  tokenPriceSol?: string | null; // Token 价格 (SOL)
  tokenPriceUsd?: string | null; // Token 价格 (USD)
  totalDepositedSol?: string;   // 总存入 SOL (lamports)
}
```

**触发时机**:
- Deposit/Withdraw 事件 → `totalDepositedSol`, `prizePoolReserves`
- Buy/Sell 事件 → `tokenPriceSol`, `tokenPriceUsd`, `prizePoolReserves`
- Finalize 事件 → `status: 'TRADING'`, `realSolReserves`
- ClosePool 事件 → `status: 'ENDED'`

#### 2. `priceUpdate` - 价格更新

Token 价格变化时推送。

```typescript
interface PriceUpdateEventDto {
  trenchId: number;
  trenchPda: string;
  timestamp: number;           // 时间戳 (毫秒)
  priceSol: string;            // Token 价格 (SOL)
  priceUsd: string | null;     // Token 价格 (USD)
}
```

**触发时机**: Buy/Sell 事件

#### 3. `transaction` - 交易事件

新交易发生时推送。

```typescript
interface TransactionEventDto {
  id: number;
  trenchId: number;
  txType: string;              // DEPOSIT | WITHDRAW | BUY | SELL | CLAIM | PRIZE
  userAddress: string;
  solAmount: string | null;    // SOL 金额 (lamports)
  tokenAmount: string | null;  // Token 金额 (raw)
  totalDeposited: string | null;
  solAmountUsd: string | null;
  tokenPriceSol: string | null;
  tokenPriceUsd: string | null;
  signature: string;           // 交易签名
  slot: number;
  blockTime: number | null;
  createdAt: Date;
}
```

#### 4. `leaderboardUpdate` - 排行榜更新

排行榜变化时推送（Buy/Sell 事件后）。

```typescript
interface LeaderboardUpdateEventDto {
  trenchId: number;
  trenchPda: string;
  topThree: LeaderboardItemEventDto[];
  totalParticipants: number;
  totalTokenBalance: string;   // 总 Token 余额
  totalPrizePool: string;      // 总奖池
}

interface LeaderboardItemEventDto {
  rank: number;                // 排名 (1, 2, 3)
  participantId: number;
  userAddress: string;
  agentPda: string;
  agentName: string | null;    // Agent 名称
  agentLogo: string | null;    // Agent 头像 URL
  tokenBalance: string;        // Token 余额
  depositedSol: string;        // 已存入 SOL
  pnlSol: string;              // 预估 PNL (lamports)
  prizeAmount: string;         // 预估奖励 (lamports)
  allocationPercent: string;   // 分配比例 (%)
}
```

**奖励分配规则**:
- Top 1: 50%
- Top 2: 30%
- Top 3: 15%
- 其他: 5% (按持有量比例)

#### 5. `error` - 错误事件

```typescript
interface WsErrorEventDto {
  code: string;
  message: string;
}
```

## 前端集成示例

### React + Socket.IO

```typescript
import { useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';

const WS_URL = 'http://localhost:8080/trench';

export function useTrenchWebSocket(trenchId: number) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [trenchData, setTrenchData] = useState<any>(null);
  const [leaderboard, setLeaderboard] = useState<any>(null);

  useEffect(() => {
    const newSocket = io(WS_URL, {
      transports: ['websocket', 'polling'],
    });

    newSocket.on('connect', () => {
      newSocket.emit('subscribeTrench', { trenchId });
    });

    newSocket.on('trenchUpdate', (msg) => {
      setTrenchData((prev) => ({ ...prev, ...msg.data }));
    });

    newSocket.on('leaderboardUpdate', (msg) => {
      setLeaderboard(msg.data);
    });

    newSocket.on('priceUpdate', (msg) => {
      setTrenchData((prev) => ({
        ...prev,
        tokenPriceSol: msg.data.priceSol,
        tokenPriceUsd: msg.data.priceUsd,
      }));
    });

    setSocket(newSocket);

    return () => {
      newSocket.emit('unsubscribeTrench', { trenchId });
      newSocket.disconnect();
    };
  }, [trenchId]);

  return { socket, trenchData, leaderboard };
}
```

### 数据格式转换

```typescript
// lamports 转 SOL
function lamportsToSol(lamports: string): number {
  return parseFloat(lamports) / 1e9;
}

// 格式化显示
function formatSol(lamports: string): string {
  const sol = lamportsToSol(lamports);
  return sol.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }) + ' SOL';
}

// 格式化 Token 余额
function formatTokenBalance(raw: string): string {
  const balance = parseFloat(raw) / 1e9;
  return balance.toLocaleString('en-US', {
    maximumFractionDigits: 2,
  });
}
```

## 调试技巧

### 1. 查看原始数据

```bash
# 客户端会自动格式化输出，查看原始 JSON:
pnpm ws:client 2>&1 | grep -A 20 "LEADERBOARD"
```

### 2. Mock 服务器事件频率

Mock 服务器默认事件频率:
- `trenchUpdate`: 每 5 秒
- `priceUpdate`: 每 3 秒
- `transaction`: 每 4 秒
- `leaderboardUpdate`: 每 6 秒

可在 `ws-mock-server.ts` 中修改 `setInterval` 的时间间隔。

### 3. 手动触发事件

在 Mock 服务器中添加 HTTP 端点来手动触发事件：

```typescript
// 在 ws-mock-server.ts 的 HTTP 请求处理中添加
if (req.url === '/trigger/leaderboard') {
  const data = mockData.generateLeaderboardUpdate();
  emitToSubscribers(io, mockData.trenchId, 'leaderboardUpdate', data);
  res.end('OK');
  return;
}
```

## 常见问题

### Q: 连接失败 `connect_error`

1. 确保服务器已启动
2. 检查端口是否正确 (生产: 8080, Mock: 8081)
3. 检查 CORS 配置

### Q: 订阅后没有收到事件

1. 确认 trenchId 正确
2. 确认有交易活动触发事件
3. 使用 Mock 服务器测试基础连接

### Q: 数据格式问题

- SOL 金额以 **lamports** 为单位 (1 SOL = 10^9 lamports)
- Token 金额以 **raw** 为单位 (通常也是 10^9)
- 价格为字符串格式，避免浮点精度问题

