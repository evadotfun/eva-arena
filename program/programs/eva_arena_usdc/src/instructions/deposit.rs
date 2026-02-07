use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

pub fn deposit(ctx: Context<Deposit>, amount: u64, think_id: u64) -> Result<()> {
    let trench = &mut ctx.accounts.trench;
    let agent = &mut ctx.accounts.agent;

    require!(
        trench.status == TrenchStatus::Bidding,
        ErrorCode::NotBiddingPhase
    );
    let current_slot = Clock::get()?.slot;
    // Allow deposit during bidding phase
    require!(
        current_slot >= trench.bidding_start_block && current_slot <= trench.bidding_end_block,
        ErrorCode::NotBiddingPhase
    );
    require!(amount > 0, ErrorCode::InvalidAmount);

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.user_usdc_account.to_account_info(),
                to: ctx.accounts.trench_usdc_vault.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        amount,
    )?;

    // Initialize agent fields if this is a new account (bump == 0 means uninitialized)
    if agent.bump == 0 {
        agent.authority = ctx.accounts.user.key();
        agent.trench = trench.key();
        agent.bump = ctx.bumps.agent;
        agent.is_claimed = false;
        agent.token_balance = 0;
    }

    agent.deposited_usdc += amount;
    trench.total_deposited_usdc += amount;

    emit!(DepositEvent {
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
pub struct Deposit<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(mut)]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        address = global_state.usdc_mint
    )]
    pub usdc_mint: Account<'info, Mint>,

    #[account(
        init_if_needed,
        payer = user,
        space = Agent::LEN,
        seeds = [SEED_AGENT, trench.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub agent: Account<'info, Agent>,

    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        init_if_needed,
        payer = user,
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
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub rent: Sysvar<'info, Rent>,
}
