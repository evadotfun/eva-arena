# EVA Events Scanner Service

扫描兜底服务，周期性检查并处理遗漏的事件，作为 Events Stream 的备份。

## 功能

- ✅ 周期性扫描链上交易 (默认 3 秒)
- ✅ 复用 `EvaEventHandlersService` 处理事件
- ✅ 支持增量同步和历史回填
- ✅ 同步状态记录 (BlockSyncState)
- ✅ 与 Events Stream 共存，通过 EventLog 去重

## 运行方式

```bash
# 开发模式
pnpm worker-scanner:dev

# 生产模式
pnpm worker-scanner:prod
```

## 配置

| 环境变量 | 默认值 | 说明 |
|----------|--------|------|
| `SOLANA_RPC_ENDPOINT` | - | Solana HTTP RPC URL |
| `EVA_SCANNER_INTERVAL_MS` | 30000 | 扫描间隔 (毫秒)，默认 30 秒 |
| `EVA_DEPLOY_SIGNATURE` | - | 合约部署签名 (可选，首次启动的起点) |

## 首次启动逻辑

Scanner 首次启动时，会按以下优先级确定起点：

1. **配置的部署签名** (`EVA_DEPLOY_SIGNATURE`) - 如果配置了，从该签名开始
2. **最新交易签名** - 获取程序的最新交易作为起点

**注意**：Scanner 不会回填历史数据，只扫描比起点更新的交易。

## 架构

```
getSignaturesForAddress + getParsedTransaction
    ↓
EvaEventsScannerService
    ↓
EvaEventHandlersService (共享)
    ↓
Database + EventBus
```

## 与其他服务的关系

- `eva-events-stream`: 使用 WebSocket 订阅接收实时事件
- `eva-events-scanner`: 本服务，作为 stream 的兜底

## 同步状态

同步状态记录在 `block_sync_state` 表，`type = EVA_SCANNER`：

| 字段 | 说明 |
|------|------|
| `last_synced_slot` | 最后扫描的 slot |
| `last_synced_signature` | 最后处理的交易签名 (用于增量同步) |
| `sync_status` | idle / syncing / error |
| `total_tx_parsed` | 总处理交易数 |

## 部署建议

### 新架构 (推荐)
同时运行 `worker-stream` 和 `worker-scanner`：
- Stream 实时接收事件
- Scanner 周期性补齐遗漏

### 事件去重
通过 EventLog 表唯一约束去重，确保 Stream 和 Scanner 不会重复处理同一事件。
