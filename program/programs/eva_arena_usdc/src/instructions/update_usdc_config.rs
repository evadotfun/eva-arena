use crate::constants::*;
use crate::state::*;
use anchor_lang::prelude::*;

pub fn update_usdc_config(
    ctx: Context<UpdateUsdcConfig>,
    usdc_mint: Pubkey,
    usdc_fee_recipient: Pubkey,
) -> Result<()> {
    let global_state = &mut ctx.accounts.global_state;
    global_state.usdc_mint = usdc_mint;
    global_state.usdc_fee_recipient = usdc_fee_recipient;

    msg!(
        "USDC config updated: usdc_mint={}, usdc_fee_recipient={}",
        usdc_mint,
        usdc_fee_recipient
    );

    Ok(())
}

#[derive(Accounts)]
pub struct UpdateUsdcConfig<'info> {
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
