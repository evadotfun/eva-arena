use anchor_lang::prelude::*;

#[event]
pub struct InitializeEvent {
    pub admin: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct WithdrawEvent {
    pub trench: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub user_deposited: u64,
    pub total_deposited: u64,
    pub trench_balance: u64,
    pub timestamp: i64,
    pub think_id: u64,
}

#[event]
pub struct CreateTrenchEvent {
    pub trench: Pubkey,
    pub creator: Pubkey,
    pub id: u64,
    pub timestamp: i64,
}

#[event]
pub struct DepositEvent {
    pub trench: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub user_deposited: u64,
    pub total_deposited: u64,
    pub trench_balance: u64,
    pub timestamp: i64,
    pub think_id: u64,
}

#[event]
pub struct FinalizeEvent {
    pub trench: Pubkey,
    pub sol_for_lp: u64,
    pub tokens_for_lp: u64,
    pub timestamp: i64,
}

#[event]
pub struct BuyEvent {
    pub trench: Pubkey,
    pub user: Pubkey,
    pub sol_amount: u64,
    pub token_amount: u64,
    pub trench_balance: u64,
    pub think_id: u64,
    pub timestamp: i64,
    // Pre-trade reserves
    pub pre_virtual_sol_reserves: u64,
    pub pre_virtual_token_reserves: u64,
    pub pre_real_sol_reserves: u64,
    pub pre_real_token_reserves: u64,
}

#[event]
pub struct SellEvent {
    pub trench: Pubkey,
    pub user: Pubkey,
    pub sol_amount: u64,
    pub token_amount: u64,
    pub trench_balance: u64,
    pub think_id: u64,
    pub timestamp: i64,
    // Pre-trade reserves
    pub pre_virtual_sol_reserves: u64,
    pub pre_virtual_token_reserves: u64,
    pub pre_real_sol_reserves: u64,
    pub pre_real_token_reserves: u64,
}

#[event]
pub struct BuyUsdcEvent {
    pub trench: Pubkey,
    pub user: Pubkey,
    pub usdc_amount: u64,
    pub token_amount: u64,
    pub trench_usdc_balance: u64,
    pub think_id: u64,
    pub timestamp: i64,
    // Pre-trade reserves
    pub pre_virtual_usdc_reserves: u64,
    pub pre_virtual_token_reserves: u64,
    pub pre_real_usdc_reserves: u64,
    pub pre_real_token_reserves: u64,
}

#[event]
pub struct SellUsdcEvent {
    pub trench: Pubkey,
    pub user: Pubkey,
    pub usdc_amount: u64,
    pub token_amount: u64,
    pub trench_usdc_balance: u64,
    pub think_id: u64,
    pub timestamp: i64,
    // Pre-trade reserves
    pub pre_virtual_usdc_reserves: u64,
    pub pre_virtual_token_reserves: u64,
    pub pre_real_usdc_reserves: u64,
    pub pre_real_token_reserves: u64,
}

#[event]
pub struct ClosePoolEvent {
    pub trench: Pubkey,
    pub sol_removed: u64,
    pub timestamp: i64,
}

#[event]
pub struct DistributePrizeEvent {
    pub trench: Pubkey,
    pub winners: Vec<Pubkey>,
    pub amounts: Vec<u64>,
    pub total_winners: u64,
    pub timestamp: i64,
}

#[event]
pub struct ClaimTokensEvent {
    pub trench: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub timestamp: i64,
}
