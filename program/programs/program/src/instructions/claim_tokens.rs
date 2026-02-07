use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

pub fn claim_tokens(ctx: Context<ClaimTokens>) -> Result<()> {
    let trench = &mut ctx.accounts.trench;
    let agent = &mut ctx.accounts.agent;

    require!(
        trench.status == TrenchStatus::Trading,
        ErrorCode::NotTradingPhase 
    );
    
    // Check if already claimed
    require!(!agent.is_claimed, ErrorCode::AlreadyClaimed);
    require!(agent.deposited_sol > 0, ErrorCode::InvalidAmount);

    // Calculate total tokens allocated for users (same logic as in finalize)
    let total_supply = INITIAL_TOKEN_SUPPLY;
    let tokens_for_lp = total_supply
        .checked_mul(INITIAL_TOKEN_RESERVE_RATIO)
        .unwrap()
        .checked_div(100)
        .unwrap();
    let total_tokens_for_users = total_supply.checked_sub(tokens_for_lp).unwrap();

    // Calculate user share: (deposited_sol / total_deposited_sol) * total_tokens_for_users
    let user_share = (agent.deposited_sol as u128)
        .checked_mul(total_tokens_for_users as u128)
        .unwrap()
        .checked_div(trench.total_deposited_sol as u128)
        .unwrap() as u64;

    require!(user_share > 0, ErrorCode::InvalidAmount);

    // Transfer tokens from Trench Vault to User
    let seeds = &[SEED_TRENCH, &trench.id.to_le_bytes(), &[trench.bump]];
    let signer = &[&seeds[..]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.trench_token_vault.to_account_info(),
                to: ctx.accounts.user_token_account.to_account_info(),
                authority: trench.to_account_info(),
            },
            signer,
        ),
        user_share,
    )?;

    // Update agent state
    agent.is_claimed = true;
    
    emit!(ClaimTokensEvent {
        trench: trench.key(),
        user: ctx.accounts.user.key(),
        amount: user_share,
        timestamp: Clock::get()?.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct ClaimTokens<'info> {
    #[account(
        seeds = [SEED_GLOBAL],
        bump
    )]
    pub global_state: Account<'info, GlobalState>,

    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(
        mut,
        seeds = [SEED_AGENT, trench.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub agent: Account<'info, Agent>,

    /// CHECK: User account, admin can claim tokens on behalf of user
    pub user: AccountInfo<'info>,

    /// Admin who can claim tokens for user
    #[account(
        mut,
        address = global_state.admin
    )]
    pub admin: Signer<'info>,

    #[account(
        mut,
        associated_token::mint = trench.token_mint,
        associated_token::authority = trench,
    )]
    pub trench_token_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = user_token_account.mint == trench.token_mint @ ErrorCode::InvalidAmount
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

