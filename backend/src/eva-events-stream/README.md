# EVA Events Stream Service

使用 WebSocket 订阅 EVA 合约事件，实时接收并处理。

## 功能

- ✅ 使用 `logsSubscribe` 订阅 EVA 合约日志
- ✅ 实时解析事件 (Anchor EventParser)
- ✅ 复用 `EvaEventHandlersService` 处理事件
- ✅ 自动重连 (指数退避)
- ✅ 健康检查 (2 分钟超时重连)
- ✅ 同步状态记录 (BlockSyncState)

## 运行方式

```bash
# 开发模式
pnpm worker-stream:dev

# 生产模式
pnpm worker-stream:prod
```

## 配置

| 环境变量 | 默认值 | 说明 |
|----------|--------|------|
| `SOLANA_RPC_ENDPOINT` | - | HTTP RPC URL |
| `SOLANA_WS_ENDPOINT` | 从 RPC URL 推导 (https→wss) | WebSocket RPC URL |
| `EVA_STREAM_MAX_RECONNECT_DELAY_S` | 60 | 最大重连延迟 (秒) |

## 架构

```
WebSocket (logsSubscribe)
    ↓
EvaEventsStreamService
    ↓
EvaEventHandlersService (共享)
    ↓
Database + EventBus
```

## 与其他服务的关系

- `eva-events-stream`: 本服务，使用 WebSocket 订阅接收实时事件
- `eva-events-scanner`: 扫描兜底服务，周期性检查遗漏事件

通过 EventLog 表的唯一约束去重，确保不会重复处理同一事件。

## 同步状态

同步状态记录在 `block_sync_state` 表，`type = EVA_STREAM`：

| 字段 | 说明 |
|------|------|
| `last_synced_slot` | 最后接收的 slot |
| `last_synced_signature` | 最后处理的交易签名 |
| `sync_status` | connected / disconnected / reconnecting |
| `total_tx_parsed` | 总处理交易数 |
