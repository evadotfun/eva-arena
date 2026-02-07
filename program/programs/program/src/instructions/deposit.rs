use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_lang::system_program;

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

    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.user.to_account_info(),
                to: trench.to_account_info(),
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

    agent.deposited_sol += amount;
    trench.total_deposited_sol += amount;

    emit!(DepositEvent {
        trench: trench.key(),
        user: ctx.accounts.user.key(),
        amount,
        user_deposited: agent.deposited_sol,
        total_deposited: trench.total_deposited_sol,
        trench_balance: trench.to_account_info().lamports(),
        timestamp: Clock::get()?.unix_timestamp,
        think_id,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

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

    pub system_program: Program<'info, System>,
}
