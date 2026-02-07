use crate::constants::*;
use crate::state::*;
use anchor_lang::prelude::*;

pub fn update_config(
    ctx: Context<UpdateConfig>,
    bidding_duration: u64,
    trading_duration: u64,
) -> Result<()> {
    let global_state = &mut ctx.accounts.global_state;
    global_state.bidding_duration = bidding_duration;
    global_state.trading_duration = trading_duration;

    msg!(
        "Config updated: bidding_duration={}, trading_duration={}",
        bidding_duration,
        trading_duration
    );

    Ok(())
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    #[account(
        mut,
        seeds = [SEED_GLOBAL],
        bump
    )]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        mut,
        address = global_state.admin
    )]
    pub admin: Signer<'info>,
}
