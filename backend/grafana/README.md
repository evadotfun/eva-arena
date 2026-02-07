# EVA Grafana 指标看板

基于 Prisma Schema 与 Admin 模块逻辑，为 Grafana 直连线上 PostgreSQL 准备的指标与 SQL。

## 导入步骤

1. 在 Grafana 中配置好 **PostgreSQL 数据源**（指向线上 DB）。
2. 顶部菜单 **Dashboards** → **New** → **Import**。
3. 点击 **Upload JSON file**，选择 `dashboards/eva-admin-metrics.json`；或复制该文件内容粘贴到 **Import via panel json**。
4. 在导入页选择 **PostgreSQL 数据源**（对应变量 `数据源`），然后点击 **Import**。
5. 打开看板后，若右上角「数据源」未选，请在下拉框中选择你的 PostgreSQL 数据源。

## 看板内容概览

| 面板 | 说明 | 数据来源 |
|------|------|----------|
| 总用户数 | 单值 | `user` 表 count |
| 总 Agent 数 | 单值 | `agent` 表 count |
| 用户总充值 (SOL) | 单值 | `user.wallet_total_deposited` 汇总后 /1e9 |
| 用户总提现 (SOL) | 单值 | `user.wallet_total_withdrawn` 汇总后 /1e9 |
| 当前轮次 (trench_id) | 单值 | `trench` 表 max(trench_id) |
| 用户注册数（按天） | 折线图 | `user.created_at` 按天聚合 |
| Agent 创建数（按天） | 折线图 | `agent.created_at` 按天聚合 |
| 用户充值金额（按天） | 柱状图 | `user_wallet_transaction` DEPOSIT，按天 sum(amount)/1e9 |
| 用户提现金额（按天） | 柱状图 | `user_wallet_transaction` WITHDRAW，按天 sum(amount)/1e9 |
| 每日解析笔数（充值/提现/买入/卖出） | 折线图 | `transaction` 按天、按 tx_type 笔数 |
| 每日成交量 (SOL) | 柱状图 | `transaction` BUY+SELL 按天 sum(sol_amount)/1e9 |

时间范围默认 **最近 30 天**，右上角可调；部分面板使用 `$__timeFilter` / `$__timeFrom()` / `$__timeTo()` 与时间范围联动。

## 单独使用 SQL

所有查询已拆成独立文件，放在 `sql/` 下，可在 Grafana 的 **Explore** 或 **New panel** 里贴入使用：

- `01_total_users.sql` - 总用户数
- `02_total_agents.sql` - 总 Agent 数
- `03_users_created_by_day.sql` - 用户按天注册
- `04_agents_created_by_day.sql` - Agent 按天创建
- `05_total_user_deposit_sol.sql` - 用户总充值 SOL
- `06_total_user_withdraw_sol.sql` - 用户总提现 SOL
- `07_user_deposit_by_day.sql` - 按天充值金额
- `08_user_withdraw_by_day.sql` - 按天提现金额
- `09_current_trench_id.sql` - 当前轮次 trench_id
- `10_daily_tx_count_by_type.sql` - 按天按类型笔数（充值/提现/买入/卖出）
- `11_daily_trading_volume_sol.sql` - 按天成交量 SOL

其中带时间范围的 SQL 使用了 Grafana 宏 `$__timeFilter(created_at)` 或 `$__timeFrom()::timestamp` / `$__timeTo()::timestamp`，在 Explore/面板里会随仪表盘时间范围生效。
