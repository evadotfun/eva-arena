use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Trench is not in bidding phase")]
    NotBiddingPhase,
    #[msg("Trench is not in trading phase")]
    NotTradingPhase,
    #[msg("Insufficient funds")]
    InsufficientFunds,
    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded,
    #[msg("Calculation overflow")]
    Overflow,
    #[msg("Invalid amount")]
    InvalidAmount,
    #[msg("Unauthorized access")]
    Unauthorized,
    #[msg("Math operation overflow")]
    MathOverflow,
    #[msg("Invalid status")]
    InvalidStatus,
    #[msg("Tokens already claimed")]
    AlreadyClaimed,
    #[msg("Trading phase not ended")]
    TradingPhaseNotEnded,
    #[msg("No liquidity available")]
    NoLiquidity,
}
