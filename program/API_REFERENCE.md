# Eva Arena API Reference / API 参考文档

This document outlines the available instructions (methods) in the Eva Arena smart contract.
本文档概述了 Eva Arena 智能合约中可用的指令（方法）。

---

## 1. initialize

**Description / 描述**
Initializes the global state of the protocol. Sets the default durations for bidding and trading phases.
初始化协议的全局状态。设置竞价和交易阶段的默认持续时间。

**Parameters / 参数**
- `bidding_duration` (u64): Duration of the bidding phase in blocks. / 竞价阶段持续的区块数。
- `trading_duration` (u64): Duration of the trading phase in blocks. / 交易阶段持续的区块数。
- `usdc_mint` (Pubkey): USDC mint address for trading. / 用于交易的 USDC Mint 地址。
- `usdc_fee_recipient` (Pubkey): USDC fee recipient token account. / 接收 USDC 手续费的代币账户。

    **Accounts / 账户**
    - `global_state`: The account storage for global config (Initialized). / 全局配置账户（被初始化）。
    - `admin`: The signer paying for initialization. / 支付初始化的签名者。

    ---

    ## 2. update_config

    **Description / 描述**
    Updates the bidding and trading durations in the global state. Only callable by the admin.
    更新全局状态中的竞价和交易持续时间。仅限管理员调用。

    **Parameters / 参数**
    - `bidding_duration` (u64): New duration of the bidding phase. / 新的竞价阶段持续时间。
    - `trading_duration` (u64): New duration of the trading phase. / 新的交易阶段持续时间。

    **Accounts / 账户**
    - `global_state`: The global config account. / 全局配置账户。
    - `admin`: The admin signer (must match global_state.admin). / 管理员签名者（必须匹配 global_state.admin）。

    ---

    ## 2.1 update_usdc_config

    **Description / 描述**
    Updates the USDC mint and fee recipient in the global state. Only callable by the admin.
    更新全局状态中的 USDC Mint 与手续费接收账户。仅限管理员调用。

    **Parameters / 参数**
    - `usdc_mint` (Pubkey): USDC mint address for trading. / 用于交易的 USDC Mint 地址。
    - `usdc_fee_recipient` (Pubkey): USDC fee recipient token account. / 接收 USDC 手续费的代币账户。

    **Accounts / 账户**
    - `global_state`: The global config account. / 全局配置账户。
    - `admin`: The admin signer (must match global_state.admin). / 管理员签名者（必须匹配 global_state.admin）。

    ---

    ## 3. create_trench

**Description / 描述**
Creates a new game session (Trench). Initializes the Trench state, creates the SPL token mint, and mints the initial supply to the trench's vault.
创建一个新的游戏会话 (Trench)。初始化 Trench 状态，创建 SPL 代币 Mint，并将初始供应量铸造到 Trench 的金库中。

**Parameters / 参数**
- `id` (u64): Unique identifier for the trench. / Trench 的唯一标识符。
- `initial_virtual_token_reserves` (u64): Initial virtual token reserves for the AMM. / AMM 的初始虚拟代币储备。

**Accounts / 账户**
- `trench`: The new Trench account. / 新的 Trench 账户。
- `token_mint`: The new SPL Token Mint. / 新的 SPL 代币 Mint。
- `token_vault`: The vault holding initial tokens. / 持有初始代币的金库。
- `creator`: The user creating the trench. / 创建 Trench 的用户。

---

## 3. deposit

**Description / 描述**
Allows a user to deposit SOL into a specific trench during the bidding phase.
允许用户在竞价阶段向特定的 Trench 存入 SOL。

**Parameters / 参数**
- `amount` (u64): Amount of lamports to deposit. / 存入的 lamports 数量。

**Accounts / 账户**
- `trench`: The target Trench account. / 目标 Trench 账户。
- `agent`: The user's agent account tracking their deposit. / 跟踪用户存款的代理账户。
- `user`: The signer depositing funds. / 存入资金的签名者。

---

## 4. finalize

**Description / 描述**
Transitions the trench from Bidding phase to Trading phase. Distributes deposited SOL between liquidity and prize pools, and initializes the AMM.
将 Trench 从竞价阶段转换为交易阶段。在流动性和奖金池之间分配存入的 SOL，并初始化 AMM。

**Parameters / 参数**
- None / 无

    **Accounts / 账户**
    - `trench`: The Trench to finalize. / 要结算的 Trench。
    - `global_state`: To read fee recipient and duration. / 用于读取费用接收者和持续时间。
    - `fee_recipient`: Receives the prize pool portion of SOL. / 接收奖金池部分的 SOL。

    ---

    ## 5. seed_usdc_liquidity

    **Description / 描述**
    Seeds USDC liquidity into the trench USDC vault for USDC trading.
    为 USDC 交易向 Trench 的 USDC 金库注入流动性。

    **Parameters / 参数**
    - `amount` (u64): Amount of USDC to seed. / 注入的 USDC 数量。

    **Accounts / 账户**
    - `trench`: The Trench state. / Trench 状态。
    - `global_state`: To read USDC config. / 读取 USDC 配置。
    - `admin`: The admin signer. / 管理员签名者。
    - `usdc_mint`: USDC Mint. / USDC Mint。
    - `trench_usdc_vault`: Trench USDC vault (ATA). / Trench 的 USDC 金库（ATA）。
    - `admin_usdc_account`: Admin USDC token account. / 管理员 USDC 代币账户。

    ---

    ## 6. buy

    **Description / 描述**
    Buy project tokens using SOL via the Bonding Curve AMM. 1% fee is charged on SOL input.
    通过联合曲线 AMM 使用 SOL 购买项目代币。对输入的 SOL 收取 1% 的手续费。

    **Parameters / 参数**
    - `amount_in` (u64): The amount of SOL to spend (including fee). / 花费的 SOL 数量（包含手续费）。
    - `max_sol_cost` (u64): Max SOL willing to pay (slippage protection). / 愿意支付的最大 SOL（滑点保护）。

    **Accounts / 账户**
    - `trench`: The Trench state. / Trench 状态。
    - `global_state`: To read fee recipient. / 读取费用接收者。
    - `fee_recipient`: Receives the 1% trading fee. / 接收 1% 交易手续费。
    - `agent`: The user's agent account. / 用户的代理账户。
    - `trench_token_vault`: The vault providing tokens. / 提供代币的金库。
    - `user_token_account`: The user's token account receiving tokens. / 接收代币的用户代币账户。
    - `user`: The buyer paying SOL. / 支付 SOL 的买家。

    ---

    ## 6.1 buy_usdc

    **Description / 描述**
    Buy project tokens using USDC via the Bonding Curve AMM. 1% fee is charged on USDC input.
    通过联合曲线 AMM 使用 USDC 购买项目代币。对输入的 USDC 收取 1% 的手续费。

    **Parameters / 参数**
    - `amount_in` (u64): The amount of tokens to buy. / 购买的代币数量。
    - `max_usdc_cost` (u64): Max USDC willing to pay (slippage protection). / 愿意支付的最大 USDC（滑点保护）。

    **Accounts / 账户**
    - `trench`: The Trench state. / Trench 状态。
    - `global_state`: To read USDC config. / 读取 USDC 配置。
    - `usdc_mint`: USDC Mint. / USDC Mint。
    - `trench_token_vault`: The vault providing tokens. / 提供代币的金库。
    - `user_token_account`: The user's token account receiving tokens. / 接收代币的用户代币账户。
    - `trench_usdc_vault`: Trench USDC vault (ATA). / Trench 的 USDC 金库（ATA）。
    - `user_usdc_account`: User USDC token account. / 用户 USDC 代币账户。
    - `fee_recipient_usdc_account`: USDC fee recipient account. / USDC 手续费接收账户。
    - `user`: The buyer paying USDC. / 支付 USDC 的买家。

    ---

    ## 7. sell

    **Description / 描述**
    Sell project tokens for SOL via the Bonding Curve AMM. 1% fee is charged on SOL output.
    通过联合曲线 AMM 出售项目代币换取 SOL。对输出的 SOL 收取 1% 的手续费。

    **Parameters / 参数**
    - `amount_in` (u64): The amount of tokens to sell. / 出售的代币数量。
    - `min_sol_output` (u64): Min SOL expected to receive (slippage protection). / 期望接收的最小 SOL（滑点保护）。

    **Accounts / 账户**
    - `trench`: The Trench state. / Trench 状态。
    - `global_state`: To read fee recipient. / 读取费用接收者。
    - `fee_recipient`: Receives the 1% trading fee. / 接收 1% 交易手续费。
    - `agent`: The user's agent account. / 用户的代理账户。
    - `trench_token_vault`: The vault receiving tokens. / 接收代币的金库。
    - `user_token_account`: The user's token account providing tokens. / 提供代币的用户代币账户。
    - `user`: The seller receiving SOL. / 接收 SOL 的卖家。

    ---

    ## 7.1 sell_usdc

    **Description / 描述**
    Sell project tokens for USDC via the Bonding Curve AMM. 1% fee is charged on USDC output.
    通过联合曲线 AMM 出售项目代币换取 USDC。对输出的 USDC 收取 1% 的手续费。

    **Parameters / 参数**
    - `amount_in` (u64): The amount of tokens to sell. / 出售的代币数量。
    - `min_usdc_output` (u64): Min USDC expected to receive (slippage protection). / 期望接收的最小 USDC（滑点保护）。

    **Accounts / 账户**
    - `trench`: The Trench state. / Trench 状态。
    - `global_state`: To read USDC config. / 读取 USDC 配置。
    - `usdc_mint`: USDC Mint. / USDC Mint。
    - `trench_token_vault`: The vault receiving tokens. / 接收代币的金库。
    - `user_token_account`: The user's token account providing tokens. / 提供代币的用户代币账户。
    - `trench_usdc_vault`: Trench USDC vault (ATA). / Trench 的 USDC 金库（ATA）。
    - `user_usdc_account`: User USDC token account. / 用户 USDC 代币账户。
    - `fee_recipient_usdc_account`: USDC fee recipient account. / USDC 手续费接收账户。
    - `user`: The seller receiving USDC. / 接收 USDC 的卖家。

    ---

    ## 8. withdraw

**Description / 描述**
Withdraw funds (SOL/Tokens) from the protocol (Logic specifics depend on implementation details in `withdraw.rs`).
从协议中提取资金（具体逻辑取决于 `withdraw.rs` 中的实现细节）。

**Parameters / 参数**
- `amount` (u64): Amount to withdraw. / 提取金额。

---

## 8. close_pool

**Description / 描述**
Closes the trench pool, likely after the trading phase ends.
关闭 Trench 池，通常在交易阶段结束后。

---

## 9. distribute_prize

**Description / 描述**
Distributes the accumulated prizes to winners.
向获胜者分发累积的奖金。

**Parameters / 参数**
- `winners` (Vec<Pubkey>): List of winner public keys. / 获胜者公钥列表。
- `amounts` (Vec<u64>): List of amounts corresponding to winners. / 对应获胜者的金额列表。

---

## 10. claim_tokens

**Description / 描述**
Allows users who deposited SOL during the bidding phase to claim their share of the tokens after the trench is finalized.
允许在竞价阶段存入 SOL 的用户在 Trench 结算后领取他们应得的代币。

**Parameters / 参数**
- None / 无

**Accounts / 账户**
- `trench`: The Trench state. / Trench 状态。
- `agent`: The user's agent account (must have deposited SOL). / 用户代理账户（必须存过 SOL）。
- `trench_token_vault`: The vault holding tokens. / 持有代币的金库。
- `user_token_account`: The user's token account to receive tokens. / 用于接收代币的用户代币账户。
- `user`: The signer claiming tokens. / 领取代币的签名者。

