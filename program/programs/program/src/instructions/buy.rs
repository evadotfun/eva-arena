use crate::amm::AMM;
use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

pub fn buy(ctx: Context<Buy>, amount_in: u64, max_sol_cost: u64, think_id: u64) -> Result<()> {
    let trench = &mut ctx.accounts.trench;

    require!(
        trench.status == TrenchStatus::Trading,
        ErrorCode::NotTradingPhase
    );
    require!(amount_in > 0, ErrorCode::InvalidAmount);
    require!(
        trench.real_sol_reserves > 0,
        ErrorCode::NoLiquidity
    );

    // Save pre-trade reserves for event
    let pre_virtual_sol_reserves = trench.virtual_sol_reserves;
    let pre_virtual_token_reserves = trench.virtual_token_reserves;
    let pre_real_sol_reserves = trench.real_sol_reserves;
    let pre_real_token_reserves = trench.real_token_reserves;

    // 1. Calculate AMM Swap
    let mut amm = AMM::new(
        trench.virtual_sol_reserves,
        trench.virtual_token_reserves,
        trench.real_sol_reserves,
        trench.real_token_reserves,
        trench.initial_virtual_token_reserves,
    );

    let result = amm
        .apply_buy(amount_in as u128)
        .ok_or(ErrorCode::MathOverflow)?;

    // Calculate fee (1%)
    let fee = result
        .sol_amount
        .checked_mul(FEE_RATE_BPS)
        .unwrap()
        .checked_div(BASIS_POINTS)
        .unwrap();
    let total_sol_cost = result.sol_amount.checked_add(fee).unwrap();

    require!(
        total_sol_cost <= max_sol_cost,
        ErrorCode::SlippageExceeded
    );

    // 2. Update Trench State
    trench.virtual_sol_reserves = amm.virtual_sol_reserves;
    trench.virtual_token_reserves = amm.virtual_token_reserves;
    trench.real_sol_reserves = amm.real_sol_reserves;
    trench.real_token_reserves = amm.real_token_reserves;

    // 3. Transfer SOL from User to Trench
    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.user.to_account_info(),
                to: trench.to_account_info(),
            },
        ),
        result.sol_amount,
    )?;

    // 4. Transfer Fee from User to Fee Recipient
    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.user.to_account_info(),
                to: ctx.accounts.fee_recipient.to_account_info(),
            },
        ),
        fee,
    )?;

    // 5. Transfer Tokens from Trench Vault to User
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
        result.token_amount,
    )?;

    emit!(BuyEvent {
        trench: trench.key(),
        user: ctx.accounts.user.key(),
        sol_amount: result.sol_amount,
        token_amount: result.token_amount,
        trench_balance: trench.to_account_info().lamports(),
        think_id,
        timestamp: Clock::get()?.unix_timestamp,
        pre_virtual_sol_reserves: pre_virtual_sol_reserves as u64,
        pre_virtual_token_reserves: pre_virtual_token_reserves as u64,
        pre_real_sol_reserves: pre_real_sol_reserves as u64,
        pre_real_token_reserves: pre_real_token_reserves as u64,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(mut)]
    pub global_state: Account<'info, GlobalState>,

    /// CHECK: Fee recipient address from GlobalState
    #[account(mut, address = global_state.fee_recipient)]
    pub fee_recipient: AccountInfo<'info>,

    #[account(mut)]
    pub user: Signer<'info>,

    /// Vault holding trench's tokens (ATA owned by trench)
    #[account(
        mut,
        associated_token::mint = trench.token_mint,
        associated_token::authority = trench,
    )]
    pub trench_token_vault: Account<'info, TokenAccount>,

    /// User's token account (must match trench's token mint)
    #[account(
        mut,
        constraint = user_token_account.mint == trench.token_mint @ ErrorCode::InvalidAmount
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
}
