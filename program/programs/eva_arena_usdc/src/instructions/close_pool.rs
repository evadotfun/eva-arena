use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;

pub fn close_pool(ctx: Context<ClosePool>) -> Result<()> {
    let trench = &mut ctx.accounts.trench;

    require!(
        trench.status == TrenchStatus::Trading,
        ErrorCode::NotTradingPhase
    );

    let current_slot = Clock::get()?.slot;
    require!(
        current_slot >= trench.trading_end_block,
        ErrorCode::TradingPhaseNotEnded // Or a new error like TradingPhaseNotEnded
    );

    // Remove all liquidity from AMM (transfer USDC to Prize Pool)
    let remaining_usdc = trench.real_usdc_reserves;

    trench.prize_pool_reserves_usdc = trench
        .prize_pool_reserves_usdc
        .checked_add(remaining_usdc as u64)
        .ok_or(ErrorCode::MathOverflow)?;

    // Reset AMM state
    trench.real_usdc_reserves = 0;
    trench.virtual_usdc_reserves = 0;

    // Update status to Ended
    trench.status = TrenchStatus::Ended;

    emit!(ClosePoolEvent {
        trench: trench.key(),
        usdc_removed: remaining_usdc as u64,
        timestamp: Clock::get()?.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct ClosePool<'info> {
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
}
