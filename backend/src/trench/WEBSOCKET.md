# Trench WebSocket API 文档

## 概述

Trench WebSocket API 提供实时数据推送功能，支持以下数据类型的实时更新：

- **trenchUpdate**: Trench 状态更新（充值、提现、状态变化等）
- **priceUpdate**: 价格更新（买入/卖出交易产生的价格变化）
- **transaction**: 新交易通知
- **leaderboardUpdate**: 排行榜更新

## 连接

### WebSocket 端点

```
ws://localhost:8080/trench
```

### 支持的传输方式

- WebSocket
- Polling

### 示例连接（JavaScript/TypeScript）

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:8080/trench', {
  transports: ['websocket', 'polling'],
});

socket.on('connect', () => {
  console.log('Connected to Trench WebSocket');
});

socket.on('disconnect', () => {
  console.log('Disconnected from Trench WebSocket');
});
```

## 订阅/取消订阅

### 订阅 Trench

订阅特定 Trench 的实时更新。

**事件名**: `subscribeTrench`

**请求数据**:
```typescript
{
  trenchId: number  // Trench 数据库 ID
}
```

**响应**:
```typescript
{
  success: boolean;
  trenchId: number;
  room: string;
}
```

**示例**:
```typescript
socket.emit('subscribeTrench', { trenchId: 1 }, (response) => {
  console.log('Subscribed:', response);
});
```

### 取消订阅 Trench

**事件名**: `unsubscribeTrench`

**请求数据**:
```typescript
{
  trenchId: number
}
```

**示例**:
```typescript
socket.emit('unsubscribeTrench', { trenchId: 1 }, (response) => {
  console.log('Unsubscribed:', response);
});
```

## 接收事件

### trenchUpdate - Trench 状态更新

当 Trench 状态发生变化时推送（如充值、提现、状态转换等）。

```typescript
socket.on('trenchUpdate', (message) => {
  const { event, data, timestamp } = message;
  console.log('Trench Update:', data);
  // data 结构:
  // {
  //   id: number;
  //   trenchId: string;
  //   trenchPda: string;
  //   status: 'BIDDING' | 'TRADING' | 'ENDED';
  //   totalDepositedSol: string;
  //   participantCount: number;
  //   transactionCount: number;
  //   totalBidSol: string;
  //   currentTokenPriceSol: string | null;
  //   currentTokenPriceUsd: string | null;
  //   updatedAt: Date;
  // }
});
```

### priceUpdate - 价格更新

当有买入/卖出交易时推送价格更新。

```typescript
socket.on('priceUpdate', (message) => {
  const { event, data, timestamp } = message;
  console.log('Price Update:', data);
  // data 结构:
  // {
  //   trenchId: number;
  //   trenchPda: string;
  //   timestamp: number;        // 毫秒时间戳
  //   priceSol: string;         // Token/SOL 价格
  //   priceUsd: string | null;  // Token/USD 价格
  //   txType: 'BUY' | 'SELL';
  //   solAmount: string;
  //   tokenAmount: string;
  //   signature: string;        // 交易签名
  // }
});
```

### transaction - 新交易

当有新交易（DEPOSIT/WITHDRAW/BUY/SELL）时推送。

```typescript
socket.on('transaction', (message) => {
  const { event, data, timestamp } = message;
  console.log('New Transaction:', data);
  // data 结构:
  // {
  //   id: number;
  //   trenchId: number;
  //   txType: 'DEPOSIT' | 'WITHDRAW' | 'BUY' | 'SELL' | 'CLAIM';
  //   userAddress: string;
  //   solAmount: string | null;
  //   tokenAmount: string | null;
  //   totalDeposited: string | null;
  //   solAmountUsd: string | null;
  //   tokenPriceSol: string | null;
  //   tokenPriceUsd: string | null;
  //   signature: string;
  //   slot: number;
  //   blockTime: number | null;
  //   createdAt: Date;
  // }
});
```

### leaderboardUpdate - 排行榜更新

当排行榜发生变化时推送（买入/卖出交易后）。

```typescript
socket.on('leaderboardUpdate', (message) => {
  const { event, data, timestamp } = message;
  console.log('Leaderboard Update:', data);
  // data 结构:
  // {
  //   trenchId: number;
  //   trenchPda: string;
  //   topThree: [
  //     {
  //       rank: number;
  //       participantId: number;
  //       userAddress: string;
  //       agentName: string | null;
  //       tokenBalance: string;
  //       depositedSol: string;
  //       pnlSol: string;
  //     }
  //   ];
  //   totalParticipants: number;
  // }
});
```

### error - 错误事件

```typescript
socket.on('error', (message) => {
  const { event, data, timestamp } = message;
  console.error('WebSocket Error:', data);
  // data 结构:
  // {
  //   code: string;
  //   message: string;
  // }
});
```

## 完整示例

```typescript
import { io } from 'socket.io-client';

// 连接
const socket = io('http://localhost:8080/trench', {
  transports: ['websocket'],
});

// 连接成功后订阅
socket.on('connect', () => {
  console.log('Connected!');
  
  // 订阅 Trench ID 1
  socket.emit('subscribeTrench', { trenchId: 1 }, (res) => {
    console.log('Subscribed:', res);
  });
});

// 监听各类事件
socket.on('trenchUpdate', (msg) => {
  console.log('[Trench Update]', msg.data);
});

socket.on('priceUpdate', (msg) => {
  console.log('[Price Update]', msg.data.priceSol);
});

socket.on('transaction', (msg) => {
  console.log('[Transaction]', msg.data.txType, msg.data.signature);
});

socket.on('leaderboardUpdate', (msg) => {
  console.log('[Leaderboard]', msg.data.topThree);
});

socket.on('error', (msg) => {
  console.error('[Error]', msg.data);
});

// 断开连接
socket.on('disconnect', () => {
  console.log('Disconnected');
});
```

## 架构说明

```
┌─────────────────┐    Redis Pub/Sub (ioredis)   ┌─────────────────┐
│   Worker 进程   │ ────────────────────────────►│   API 进程      │
│ (Eva Indexer)   │                              │ (WebSocket GW)  │
│  发布事件       │                              │  订阅事件+推送   │
└─────────────────┘                              └────────┬────────┘
                                                          │
                                                          │ WebSocket
                                                          ▼
                                                 ┌─────────────────┐
                                                 │   客户端        │
                                                 └─────────────────┘
```

- **Worker 进程**: 监听链上事件，处理后通过 Redis Pub/Sub 发布事件
- **API 进程**: 订阅 Redis 事件，通过 WebSocket 推送给客户端
- **客户端**: 连接 WebSocket，订阅感兴趣的 Trench，接收实时更新
- **Redis**: 使用 `ioredis`（BullMQ 的依赖）实现 Pub/Sub，无需额外安装

## 注意事项

1. 客户端需要显式订阅 Trench 才能收到该 Trench 的事件
2. 每个客户端可以订阅多个 Trench
3. 断开连接后订阅会自动清理
4. 消息格式统一为 `{ event, data, timestamp }`
