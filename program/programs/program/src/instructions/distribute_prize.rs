use crate::errors::ErrorCode;
use crate::events::*;
use crate::state::*;
use anchor_lang::prelude::*;

pub fn distribute_prize(
    ctx: Context<DistributePrize>,
    winners: Vec<Pubkey>,
    amounts: Vec<u64>,
) -> Result<()> {
    let trench = &mut ctx.accounts.trench;

    require!(
        trench.status == TrenchStatus::Ended,
        ErrorCode::InvalidStatus
    );

    require!(winners.len() == amounts.len(), ErrorCode::InvalidAmount);

    // Transfer SOL from Trench Prize Pool to winners
    for (winner, amount) in winners.iter().zip(amounts.iter()) {
        require!(
            trench.prize_pool_reserves >= *amount,
            ErrorCode::InsufficientFunds
        );

        trench.prize_pool_reserves = trench.prize_pool_reserves.checked_sub(*amount).unwrap();

        **trench.to_account_info().try_borrow_mut_lamports()? -= amount;

        // Find the winner account in remaining_accounts
        let winner_account = ctx
            .remaining_accounts
            .iter()
            .find(|acc| acc.key() == *winner)
            .ok_or(ErrorCode::InvalidAmount)?;

        **winner_account.to_account_info().try_borrow_mut_lamports()? += amount;
    }

    let total_winners = winners.len() as u64;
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

    /// CHECK: Fee recipient address from GlobalState
    #[account(mut, address = global_state.fee_recipient)]
    pub fee_recipient: AccountInfo<'info>,

    #[account(
        mut,
        address = global_state.admin
    )]
    pub admin: Signer<'info>,

    pub system_program: Program<'info, System>,
}
