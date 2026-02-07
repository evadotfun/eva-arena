use anchor_lang::prelude::*;

#[account]
pub struct GlobalState {
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    pub usdc_mint: Pubkey,
    pub usdc_fee_recipient: Pubkey,
    pub total_trenches: u64,
    pub bidding_duration: u64,
    pub trading_duration: u64,
}

#[account]
pub struct Trench {
    pub id: u64,
    pub creator: Pubkey,
    pub authority: Pubkey, // PDA authority for vault
    pub status: TrenchStatus,
    pub total_deposited_sol: u64,

    // AMM State
    pub virtual_sol_reserves: u128,
    pub virtual_token_reserves: u128,
    pub real_sol_reserves: u128,
    pub real_token_reserves: u128,
    pub initial_virtual_token_reserves: u128,
    pub virtual_usdc_reserves: u128,
    pub real_usdc_reserves: u128,

    pub bidding_start_block: u64,
    pub bidding_end_block: u64,
    pub trading_end_block: u64,

    pub token_mint: Pubkey,

    pub start_time: i64,
    pub prize_pool_reserves: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Eq, Debug)]
pub enum TrenchStatus {
    Bidding,
    Trading,
    Ended,
}

#[account]
pub struct Agent {
    pub authority: Pubkey,
    pub trench: Pubkey,
    pub deposited_sol: u64,
    pub token_balance: u64,
    pub is_claimed: bool,
    pub bump: u8,
}

impl GlobalState {
    pub const LEN: usize = 8 + 32 + 32 + 32 + 32 + 8 + 8 + 8;
}

impl Trench {
    pub const LEN: usize =
        8 + 8 + 32 + 32 + 1 + 8 + 16 + 16 + 16 + 16 + 16 + 16 + 16 + 8 + 8 + 8 + 32 + 8 + 8 + 1;
}

impl Agent {
    pub const LEN: usize = 8 + 32 + 32 + 8 + 8 + 1 + 1;
}
