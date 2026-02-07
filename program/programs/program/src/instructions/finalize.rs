use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::Token;

pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
    let trench = &mut ctx.accounts.trench;
    let global_state = &ctx.accounts.global_state;

    msg!("Finalize: checking trench status");
    msg!("Status: {:?}", trench.status);
    require!(
        trench.status == TrenchStatus::Bidding,
        ErrorCode::NotBiddingPhase
    );

    let current_slot = Clock::get()?.slot;
    msg!(
        "Current slot: {}, bidding_end_block: {}",
        current_slot,
        trench.bidding_end_block
    );
    require!(
        current_slot >= trench.bidding_end_block,
        ErrorCode::NotBiddingPhase // Or a new error like BiddingPhaseNotEnded
    );

    // 1. Calculate SOL distribution
    let total_sol = trench.total_deposited_sol;
    let sol_for_lp = total_sol
        .checked_mul(INITIAL_SOL_RESERVE_RATIO)
        .unwrap()
        .checked_div(100)
        .unwrap();
    let sol_for_prize = total_sol.checked_sub(sol_for_lp).unwrap();

    // 2. Calculate Token distribution
    let total_supply = INITIAL_TOKEN_SUPPLY;
    let tokens_for_lp = total_supply
        .checked_mul(INITIAL_TOKEN_RESERVE_RATIO)
        .unwrap()
        .checked_div(100)
        .unwrap();
    let _tokens_for_users = total_supply.checked_sub(tokens_for_lp).unwrap();

    // 3. Keep Prize Pool SOL in Trench (for later distribution)
    trench.prize_pool_reserves = trench
        .prize_pool_reserves
        .checked_add(sol_for_prize)
        .ok_or(ErrorCode::MathOverflow)?;

    // 4. Initialize AMM State
    // virtual_sol = real_sol(20%) + prize_pool(80%) = total_sol
    // This ensures bonding curve opening price = stage 1 final price
    // Opening price = virtual_sol / virtual_token = total_sol / tokens_for_lp
    trench.real_sol_reserves = sol_for_lp as u128;
    trench.real_token_reserves = tokens_for_lp as u128;
    trench.virtual_sol_reserves = total_sol as u128; // = sol_for_lp + sol_for_prize
    trench.virtual_token_reserves = tokens_for_lp as u128;

    // 5. Update Trench State
    trench.status = TrenchStatus::Trading;

    msg!("Trench Finalized: Bonding Curve Trading Started");
    msg!("SOL for LP: {}", sol_for_lp);
    msg!("Tokens for LP: {}", tokens_for_lp);
    msg!("Virtual SOL: {}", trench.virtual_sol_reserves);
    msg!("Virtual Tokens: {}", trench.virtual_token_reserves);

    emit!(FinalizeEvent {
        trench: trench.key(),
        sol_for_lp,
        tokens_for_lp,
        timestamp: Clock::get()?.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct Finalize<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(mut)]
    pub global_state: Account<'info, GlobalState>,

    /// CHECK: Fee recipient address from GlobalState
    #[account(mut, address = global_state.fee_recipient)]
    pub fee_recipient: AccountInfo<'info>,

    #[account(
        mut,
        address = global_state.admin
    )]
    pub admin: Signer<'info>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub rent: Sysvar<'info, Rent>,
}
