use anchor_lang::prelude::*;

pub mod amm;
pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod state;

use instructions::*;

// TODO: replace with the real program id for deployment.
declare_id!("EVAe6D18cbeZq2ePP734Pyshed3WfbrnhPG7aKH53Ho5");

#[program]
pub mod eva_arena_usdc {
    use super::*;

    pub fn initialize(
        ctx: Context<Initialize>,
        bidding_duration: u64,
        trading_duration: u64,
        usdc_mint: Pubkey,
        usdc_fee_recipient: Pubkey,
    ) -> Result<()> {
        instructions::initialize(ctx, bidding_duration, trading_duration, usdc_mint, usdc_fee_recipient)
    }

    pub fn update_config(
        ctx: Context<UpdateConfig>,
        bidding_duration: u64,
        trading_duration: u64,
    ) -> Result<()> {
        instructions::update_config::update_config(ctx, bidding_duration, trading_duration)
    }

    pub fn update_usdc_config(
        ctx: Context<UpdateUsdcConfig>,
        usdc_mint: Pubkey,
        usdc_fee_recipient: Pubkey,
    ) -> Result<()> {
        instructions::update_usdc_config::update_usdc_config(ctx, usdc_mint, usdc_fee_recipient)
    }

    pub fn create_trench(
        ctx: Context<CreateTrench>,
        id: u64,
        initial_virtual_token_reserves: u64,
    ) -> Result<()> {
        instructions::create_trench::create_trench(ctx, id, initial_virtual_token_reserves)
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64, think_id: u64) -> Result<()> {
        instructions::deposit(ctx, amount, think_id)
    }

    pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
        instructions::finalize(ctx)
    }

    pub fn buy_usdc(
        ctx: Context<BuyUsdc>,
        amount_in: u64,
        max_usdc_cost: u64,
        think_id: u64,
    ) -> Result<()> {
        instructions::buy_usdc(ctx, amount_in, max_usdc_cost, think_id)
    }

    pub fn sell_usdc(
        ctx: Context<SellUsdc>,
        amount_in: u64,
        min_usdc_output: u64,
        think_id: u64,
    ) -> Result<()> {
        instructions::sell_usdc(ctx, amount_in, min_usdc_output, think_id)
    }

    pub fn seed_usdc_liquidity(ctx: Context<SeedUsdcLiquidity>, amount: u64) -> Result<()> {
        instructions::seed_usdc_liquidity(ctx, amount)
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64, think_id: u64) -> Result<()> {
        instructions::withdraw::withdraw(ctx, amount, think_id)
    }

    pub fn close_pool(ctx: Context<ClosePool>) -> Result<()> {
        instructions::close_pool::close_pool(ctx)
    }

    pub fn distribute_prize(
        ctx: Context<DistributePrize>,
        winner: Pubkey,
        amount: u64,
    ) -> Result<()> {
        instructions::distribute_prize::distribute_prize(ctx, winner, amount)
    }

    pub fn claim_tokens(ctx: Context<ClaimTokens>) -> Result<()> {
        instructions::claim_tokens::claim_tokens(ctx)
    }
}
