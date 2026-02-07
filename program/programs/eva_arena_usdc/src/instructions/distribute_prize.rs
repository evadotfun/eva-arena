use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

pub fn distribute_prize(
    ctx: Context<DistributePrize>,
    winner: Pubkey,
    amount: u64,
) -> Result<()> {
    let trench = &mut ctx.accounts.trench;

    require!(
        trench.status == TrenchStatus::Ended,
        ErrorCode::InvalidStatus
    );

    require!(
        trench.prize_pool_reserves_usdc >= amount,
        ErrorCode::InsufficientFunds
    );

    require!(
        ctx.accounts.winner_usdc_account.owner == winner
            && ctx.accounts.winner_usdc_account.mint == ctx.accounts.usdc_mint.key(),
        ErrorCode::InvalidAmount
    );

    trench.prize_pool_reserves_usdc = trench
        .prize_pool_reserves_usdc
        .checked_sub(amount)
        .ok_or(ErrorCode::MathOverflow)?;

    let seeds = &[SEED_TRENCH, &trench.id.to_le_bytes(), &[trench.bump]];
    let signer = &[&seeds[..]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.trench_usdc_vault.to_account_info(),
                to: ctx.accounts.winner_usdc_account.to_account_info(),
                authority: trench.to_account_info(),
            },
            signer,
        ),
        amount,
    )?;

    let winners = vec![winner];
    let amounts = vec![amount];
    let total_winners = 1;
    emit!(DistributePrizeEvent {
        trench: trench.key(),
        winners,
        amounts,
        total_winners,
        timestamp: Clock::get()?.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct DistributePrize<'info> {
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

    #[account(mut)]
    pub winner_usdc_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}
