use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
// use anchor_lang::system_program;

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
    require!(agent.deposited_sol >= amount, ErrorCode::InsufficientFunds);

    // Transfer SOL from Trench to User
    **trench.to_account_info().try_borrow_mut_lamports()? -= amount;
    **ctx
        .accounts
        .user
        .to_account_info()
        .try_borrow_mut_lamports()? += amount;

    agent.deposited_sol -= amount;
    trench.total_deposited_sol -= amount;

    emit!(WithdrawEvent {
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
pub struct Withdraw<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(
        mut,
        seeds = [SEED_AGENT, trench.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub agent: Account<'info, Agent>,

    #[account(mut)]
    pub user: Signer<'info>,

    pub system_program: Program<'info, System>,
}
