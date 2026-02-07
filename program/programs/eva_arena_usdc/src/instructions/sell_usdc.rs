use crate::amm::AMM;
use crate::constants::*;
use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

pub fn sell_usdc(
    ctx: Context<SellUsdc>,
    amount_in: u64,
    min_usdc_output: u64,
    think_id: u64,
) -> Result<()> {
    let trench = &mut ctx.accounts.trench;

    require!(
        trench.status == TrenchStatus::Trading,
        ErrorCode::NotTradingPhase
    );
    require!(amount_in > 0, ErrorCode::InvalidAmount);

    // Save pre-trade reserves for event
    let pre_virtual_usdc_reserves = trench.virtual_usdc_reserves;
    let pre_virtual_token_reserves = trench.virtual_token_reserves;
    let pre_real_usdc_reserves = trench.real_usdc_reserves;
    let pre_real_token_reserves = trench.real_token_reserves;

    // 1. Calculate AMM Swap
    let mut amm = AMM::new(
        trench.virtual_usdc_reserves,
        trench.virtual_token_reserves,
        trench.real_usdc_reserves,
        trench.real_token_reserves,
        trench.initial_virtual_token_reserves,
    );

    let result = amm
        .apply_sell(amount_in as u128)
        .ok_or(ErrorCode::MathOverflow)?;

    // Calculate fee (1%)
    let fee = result
        .usdc_amount
        .checked_mul(FEE_RATE_BPS)
        .unwrap()
        .checked_div(BASIS_POINTS)
        .unwrap();
    let net_usdc_output = result.usdc_amount.checked_sub(fee).unwrap();

    require!(
        net_usdc_output >= min_usdc_output,
        ErrorCode::SlippageExceeded
    );

    // 2. Update Trench State
    trench.virtual_usdc_reserves = amm.virtual_usdc_reserves;
    trench.virtual_token_reserves = amm.virtual_token_reserves;
    trench.real_usdc_reserves = amm.real_usdc_reserves;
    trench.real_token_reserves = amm.real_token_reserves;

    // 3. Transfer Tokens from User to Trench Vault
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.user_token_account.to_account_info(),
                to: ctx.accounts.trench_token_vault.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        result.token_amount,
    )?;

    // 4. Transfer Net USDC from Trench Vault to User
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
        net_usdc_output,
    )?;

    // 5. Transfer Fee USDC from Trench Vault to Fee Recipient
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.trench_usdc_vault.to_account_info(),
                to: ctx.accounts.fee_recipient_usdc_account.to_account_info(),
                authority: trench.to_account_info(),
            },
            signer,
        ),
        fee,
    )?;

    emit!(SellUsdcEvent {
        trench: trench.key(),
        user: ctx.accounts.user.key(),
        usdc_amount: net_usdc_output,
        token_amount: result.token_amount,
        trench_usdc_balance: ctx.accounts.trench_usdc_vault.amount,
        think_id,
        timestamp: Clock::get()?.unix_timestamp,
        pre_virtual_usdc_reserves: pre_virtual_usdc_reserves as u64,
        pre_virtual_token_reserves: pre_virtual_token_reserves as u64,
        pre_real_usdc_reserves: pre_real_usdc_reserves as u64,
        pre_real_token_reserves: pre_real_token_reserves as u64,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct SellUsdc<'info> {
    #[account(mut)]
    pub trench: Account<'info, Trench>,

    #[account(mut)]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        address = global_state.usdc_mint
    )]
    pub usdc_mint: Account<'info, Mint>,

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

    /// USDC vault for trench (ATA owned by trench)
    #[account(
        mut,
        associated_token::mint = usdc_mint,
        associated_token::authority = trench,
    )]
    pub trench_usdc_vault: Account<'info, TokenAccount>,

    /// User's USDC account
    #[account(
        mut,
        constraint = user_usdc_account.mint == usdc_mint.key() @ ErrorCode::InvalidAmount,
        constraint = user_usdc_account.owner == user.key() @ ErrorCode::Unauthorized
    )]
    pub user_usdc_account: Account<'info, TokenAccount>,

    /// Fee recipient USDC account
    #[account(
        mut,
        address = global_state.usdc_fee_recipient
    )]
    pub fee_recipient_usdc_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}
