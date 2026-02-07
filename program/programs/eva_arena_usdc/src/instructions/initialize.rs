use crate::constants::*;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;

pub fn initialize(
    ctx: Context<Initialize>,
    bidding_duration: u64,
    trading_duration: u64,
    usdc_mint: Pubkey,
    usdc_fee_recipient: Pubkey,
) -> Result<()> {
    let global_state = &mut ctx.accounts.global_state;
    global_state.admin = ctx.accounts.admin.key();
    global_state.fee_recipient = ctx.accounts.admin.key();
    global_state.usdc_mint = usdc_mint;
    global_state.usdc_fee_recipient = usdc_fee_recipient;
    global_state.total_trenches = 0;
    global_state.bidding_duration = bidding_duration;
    global_state.trading_duration = trading_duration;

    emit!(InitializeEvent {
        admin: ctx.accounts.admin.key(),
        timestamp: Clock::get()?.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(
        init,
        payer = admin,
        space = GlobalState::LEN,
        seeds = [SEED_GLOBAL],
        bump
    )]
    pub global_state: Account<'info, GlobalState>,

    #[account(mut)]
    pub admin: Signer<'info>,

    pub system_program: Program<'info, System>,
}
