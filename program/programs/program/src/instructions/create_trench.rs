use crate::constants::*;
use crate::errors::ErrorCode as ArenaErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount};

pub fn create_trench(
    ctx: Context<CreateTrench>,
    id: u64,
    initial_virtual_token_reserves: u64,
) -> Result<()> {
    let trench_key = ctx.accounts.trench.key();
    let trench = &mut ctx.accounts.trench;
    let global_state = &mut ctx.accounts.global_state;

    require!(
        ctx.accounts.creator.key() == global_state.admin,
        ArenaErrorCode::Unauthorized
    );

    trench.id = id;
    trench.creator = ctx.accounts.creator.key();
    trench.authority = trench_key;
    trench.status = TrenchStatus::Bidding;
    trench.total_deposited_sol = 0;

    // Initialize AMM state
    trench.virtual_sol_reserves = 0;
    trench.virtual_token_reserves = 0;
    trench.real_sol_reserves = 0;
    trench.real_token_reserves = 0;
    trench.initial_virtual_token_reserves = initial_virtual_token_reserves as u128;
    trench.virtual_usdc_reserves = 0;
    trench.real_usdc_reserves = 0;

    let current_slot = Clock::get()?.slot;
    trench.bidding_start_block = current_slot;
    trench.bidding_end_block = current_slot + global_state.bidding_duration;
    trench.trading_end_block = current_slot + global_state.trading_duration; // Will be set in finalize

    trench.token_mint = ctx.accounts.token_mint.key();
    trench.start_time = Clock::get()?.unix_timestamp;
    trench.prize_pool_reserves = 0;
    trench.bump = ctx.bumps.trench;

    // Mint initial supply to vault
    let trench_seeds = &[SEED_TRENCH, &id.to_le_bytes(), &[trench.bump]];
    let signer_seeds = &[&trench_seeds[..]];

    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            MintTo {
                mint: ctx.accounts.token_mint.to_account_info(),
                to: ctx.accounts.token_vault.to_account_info(),
                authority: trench.to_account_info(),
            },
            signer_seeds,
        ),
        INITIAL_TOKEN_SUPPLY,
    )?;

    global_state.total_trenches += 1;

    emit!(CreateTrenchEvent {
        trench: trench_key,
        creator: ctx.accounts.creator.key(),
        id,
        timestamp: trench.start_time,
    });

    Ok(())
}

#[derive(Accounts)]
#[instruction(id: u64)]
pub struct CreateTrench<'info> {
    #[account(mut)]
    pub global_state: Account<'info, GlobalState>,

    #[account(
        init,
        payer = creator,
        space = Trench::LEN,
        seeds = [SEED_TRENCH, &id.to_le_bytes()],
        bump
    )]
    pub trench: Account<'info, Trench>,

    #[account(
        init,
        payer = creator,
        mint::decimals = 6,
        mint::authority = trench,
        seeds = [b"mint", trench.key().as_ref()],
        bump
    )]
    pub token_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = creator,
        associated_token::mint = token_mint,
        associated_token::authority = trench,
    )]
    pub token_vault: Account<'info, TokenAccount>,

    #[account(mut)]
    pub creator: Signer<'info>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub rent: Sysvar<'info, Rent>,
}
