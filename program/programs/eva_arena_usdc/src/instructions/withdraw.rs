use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

pub fn withdraw(ctx: Context<Withdraw>, amount: u64, think_id: u64) -> Result<()> {
    let trench = &mut ctx.accounts.trench;
    let agent = &mut ctx.accounts.agent;

    require!(
        trench.status == TrenchStatus::Bidding,
        ErrorCode::NotBiddingPhase
    );
    let current_slot = Clock::get()?.slot;
    // Allow withdraw during bidding phase; duration=0 means allow until finalize is called
    require!(
        current_slot >= trench.bidding_start_block,
        ErrorCode::NotBiddingPhase
    );
    require!(amount > 0, ErrorCode::InvalidAmount);
    require!(agent.deposited_usdc >= amount, ErrorCode::InsufficientFunds);

    // Transfer USDC from Trench Vault to User
    let seeds = &[SEED_TRENCH, &trench.id.to_le_bytes(), &[trench.bump]];
    let signer = &[&seeds[..]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.trench_usdc_vault.to_account_info(),
                to: ctx.accounts.user_usdc_account.to_account_info(),
                authority: trench.to_account_info(),
            },
            signer,
        ),
        amount,
    )?;

    agent.deposited_usdc -= amount;
    trench.total_deposited_usdc -= amount;

    emit!(WithdrawEvent {
        trench: trench.key(),
        user: ctx.accounts.user.key(),
        amount,
        user_deposited: agent.deposited_usdc,
        total_deposited: trench.total_deposited_usdc,
        trench_usdc_balance: ctx.accounts.trench_usdc_vault.amount,
        timestamp: Clock::get()?.unix_timestamp,
        think_id,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(mut)]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        address = global_state.usdc_mint
    )]
    pub usdc_mint: Account<'info, Mint>,

    #[account(
        mut,
        seeds = [SEED_AGENT, trench.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub agent: Account<'info, Agent>,

    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        associated_token::mint = usdc_mint,
        associated_token::authority = trench,
    )]
    pub trench_usdc_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = user_usdc_account.mint == usdc_mint.key() @ ErrorCode::InvalidAmount,
        constraint = user_usdc_account.owner == user.key() @ ErrorCode::Unauthorized
    )]
    pub user_usdc_account: Account<'info, TokenAccount>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
}
