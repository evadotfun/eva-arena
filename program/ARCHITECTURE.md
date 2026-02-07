# Eva Arena Architecture & Flow Document / 架构与流程文档

## 1. Overview / 概述

**English**
Eva Arena is a Solana-based program that manages game sessions called "Trenches". Each Trench operates in two distinct phases: **Bidding** and **Trading**. The system combines a crowdfunding mechanism (Bidding) with an Automated Market Maker (AMM) bonding curve (Trading) to create a dynamic token economy for each game session.

**Chinese**
Eva Arena 是一个基于 Solana 的程序，用于管理称为 "Trenches"（战壕/赛局）的游戏会话。每个 Trench 分为两个阶段运行：**竞价 (Bidding)** 和 **交易 (Trading)**。该系统结合了众筹机制（竞价）和自动做市商 (AMM) 联合曲线（交易），为每个游戏会话创建动态的代币经济。

---

## 2. Core Entities / 核心实体

### 2.1 GlobalState / 全局状态
- **English**: Stores configuration for the entire protocol, including admin keys, fee recipients, and default durations for bidding and trading phases.
- **Chinese**: 存储整个协议的配置，包括管理员密钥、费用接收者以及竞价和交易阶段的默认持续时间。

### 2.2 Trench / 战壕 (Game Session)
- **English**: Represents a single game instance. It holds the state of the game, including:
  - Status (Bidding, Trading, Ended)
  - Total deposited SOL
  - AMM Reserves (Virtual/Real SOL and Tokens)
  - Timestamps and Block numbers for phase transitions
  - The Mint address for the game token
- **Chinese**: 代表单个游戏实例。它保存游戏的状态，包括：
  - 状态（竞价中、交易中、已结束）
  - 总存入 SOL
  - AMM 储备（虚拟/真实 SOL 和代币）
  - 阶段转换的时间戳和区块高度
  - 游戏代币的铸造地址 (Mint)

### 2.3 Agent / 代理
- **English**: Represents a user's participation in a specific Trench. It tracks the user's deposited SOL and token balances within the context of that Trench.
- **Chinese**: 代表用户在特定 Trench 中的参与情况。它跟踪用户在该 Trench 中的 SOL 存款和代币余额。

---

## 3. Workflow / 工作流程

### Phase 1: Initialization & Creation / 初始化与创建
1.  **Initialize Protocol**: The admin sets up the `GlobalState`.
    *   *管理员设置 `GlobalState`。*
2.  **Create Trench**: A user creates a new Trench.
    *   This initializes the `Trench` account.
    *   A new SPL Token Mint is created specifically for this Trench.
    *   The initial token supply is minted to a vault owned by the Trench.
    *   *用户创建一个新的 Trench。初始化 Trench 账户，创建该 Trench 专用的 SPL 代币 Mint，并将初始代币供应铸造到 Trench 拥有的金库中。*

### Phase 2: Bidding Phase / 竞价阶段
1.  **Deposit**: Users deposit SOL into the Trench via `deposit` instruction.
    *   Funds are collected in the Trench account.
    *   User participation is recorded in their `Agent` account.
    *   *用户通过 `deposit` 指令将 SOL 存入 Trench。资金汇集在 Trench 账户中，用户的参与记录在他们的 `Agent` 账户中。*
2.  **Wait**: The phase continues for `bidding_duration` blocks.
    *   *此阶段持续 `bidding_duration` 个区块。*

    ### Phase 3: Finalization (Transition) / 结算（过渡）
    1.  **Trigger**: Once the bidding duration passes, the `finalize` instruction is called.
        *   *一旦竞价时间结束，调用 `finalize` 指令。*
    2.  **Distribution**: The total deposited SOL is split based on configured ratios:
        *   **Liquidity Pool (LP)**: A portion remains in the Trench to back the bonding curve.
        *   **Prize Pool**: A portion is tracked in the Trench state (`prize_pool_reserves`) for later distribution.
        *   *总存入的 SOL 根据配置的比例进行分配：一部分留在 Trench 中作为联合曲线的流动性 (LP)，另一部分作为奖金池记录在 Trench 状态中 (`prize_pool_reserves`) 供后续分发。*
    3.  **AMM Setup**: The AMM is initialized with Real and Virtual reserves based on the LP SOL and Tokens.
        *   *根据 LP 的 SOL 和代币初始化 AMM 的真实和虚拟储备。*
    4.  **State Change**: Trench status updates to `Trading`.
        *   *Trench 状态更新为 `Trading`。*

    ### Phase 4: Trading Phase / 交易阶段
    1.  **Claim Tokens**: Users who deposited SOL during the Bidding Phase can claim their share of tokens via `claim_tokens`.
        *   *领取代币：在竞价阶段存入 SOL 的用户可以通过 `claim_tokens` 领取他们的代币份额。*
    2.  **Bonding Curve**: Users can trade the Trench tokens against the SOL liquidity.
        *   **Buy**: User sends SOL (incl. 1% fee) -> Receives Tokens (Price determined by AMM, slippage protected).
        *   **Sell**: User sends Tokens -> Receives SOL (minus 1% fee) (Slippage protected).
        *   *用户可以根据联合曲线用 SOL 交易 Trench 代币。买入：SOL（含1%费用）换代币（滑点保护）；卖出：代币换 SOL（扣除1%费用）（滑点保护）。*
    3.  **Close**: Eventually, the pool can be closed and prizes distributed via `close_pool` and `distribute_prize`.
        *   *最终，可以通过 `close_pool` 和 `distribute_prize` 关闭池子并分发奖金。*

---

## 4. Technical Architecture Diagram / 技术架构图

```mermaid
graph TD
    Admin[Admin] -->|Initialize| GlobalState
    User[User] -->|Create Trench| Trench[Trench Account]
    Trench -->|Owns| Vault[Token Vault]
    Trench -->|Mint Authority| Mint[Token Mint]

    subgraph Bidding Phase
    User -->|Deposit SOL| Trench
    User -->|Tracked in| Agent[Agent Account]
    end

    subgraph Finalization
    Trench -->|Track Prize Pool| Trench_State[Prize Pool Reserves]
    Trench -.->|Init AMM| AMM_State[AMM Reserves]
    end

    subgraph Trading Phase
    User -->|Claim Tokens| Trench
    Trench -->|Transfer Claimed Tokens| User
    User -->|Buy (SOL + 1% Fee)| Trench
    Trench -->|Transfer Fee| FeeRecipient[Fee Recipient]
    Trench -->|Transfer Tokens| User
    User -->|Sell (Tokens)| Trench
    Trench -->|Transfer Fee| FeeRecipient
    Trench -->|Transfer SOL - Fee| User
    end
```

