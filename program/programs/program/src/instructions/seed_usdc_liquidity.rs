use crate::errors::ErrorCode;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

pub fn seed_usdc_liquidity(ctx: Context<SeedUsdcLiquidity>, amount: u64) -> Result<()> {
    let trench = &mut ctx.accounts.trench;

    require!(
        trench.status == TrenchStatus::Trading,
        ErrorCode::NotTradingPhase
    );
    require!(amount > 0, ErrorCode::InvalidAmount);

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.admin_usdc_account.to_account_info(),
                to: ctx.accounts.trench_usdc_vault.to_account_info(),
                authority: ctx.accounts.admin.to_account_info(),
            },
        ),
        amount,
    )?;

    trench.real_usdc_reserves = trench
        .real_usdc_reserves
        .checked_add(amount as u128)
        .ok_or(ErrorCode::MathOverflow)?;
    trench.virtual_usdc_reserves = trench
        .virtual_usdc_reserves
        .checked_add(amount as u128)
        .ok_or(ErrorCode::MathOverflow)?;

    Ok(())
}

#[derive(Accounts)]
pub struct SeedUsdcLiquidity<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(mut)]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        mut,
        address = global_state.admin
    )]
    pub admin: Signer<'info>,

    #[account(
        address = global_state.usdc_mint
    )]
    pub usdc_mint: Account<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = usdc_mint,
        associated_token::authority = trench,
    )]
    pub trench_usdc_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = admin_usdc_account.mint == usdc_mint.key() @ ErrorCode::InvalidAmount,
        constraint = admin_usdc_account.owner == admin.key() @ ErrorCode::Unauthorized
    )]
    pub admin_usdc_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}
