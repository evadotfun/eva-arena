use anchor_lang::prelude::*;
use std::fmt;

#[derive(Debug, AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct BuyResult {
    pub token_amount: u64,
    pub sol_amount: u64,
}

#[derive(Debug, AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct SellResult {
    pub token_amount: u64,
    pub sol_amount: u64,
}

#[derive(Debug, AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct AMM {
    pub virtual_sol_reserves: u128,
    pub virtual_token_reserves: u128,
    pub real_sol_reserves: u128,
    pub real_token_reserves: u128,
    pub initial_virtual_token_reserves: u128,
}

impl AMM {
    pub fn new(
        virtual_sol_reserves: u128,
        virtual_token_reserves: u128,
        real_sol_reserves: u128,
        real_token_reserves: u128,
        initial_virtual_token_reserves: u128,
    ) -> Self {
        AMM {
            virtual_sol_reserves,
            virtual_token_reserves,
            real_sol_reserves,
            real_token_reserves,
            initial_virtual_token_reserves,
        }
    }

    pub fn get_buy_price(&self, tokens: u128) -> Option<u128> {
        if tokens == 0 || tokens > self.virtual_token_reserves {
            return None;
        }

        let product_of_reserves = self
            .virtual_sol_reserves
            .checked_mul(self.virtual_token_reserves)?;
        let new_virtual_token_reserves = self.virtual_token_reserves.checked_sub(tokens)?;
        
        // Use proper ceiling division: only round up when there's a remainder
        let quotient = product_of_reserves.checked_div(new_virtual_token_reserves)?;
        let remainder = product_of_reserves.checked_rem(new_virtual_token_reserves)?;
        let new_virtual_sol_reserves = if remainder > 0 {
            quotient.checked_add(1)?
        } else {
            quotient
        };
        
        let amount_needed = new_virtual_sol_reserves.checked_sub(self.virtual_sol_reserves)?;

        Some(amount_needed)
    }

    pub fn apply_buy(&mut self, token_amount: u128) -> Option<BuyResult> {
        let final_token_amount = if token_amount > self.real_token_reserves {
            self.real_token_reserves
        } else {
            token_amount
        };

        let sol_amount = self.get_buy_price(final_token_amount)?;

        self.virtual_token_reserves = self
            .virtual_token_reserves
            .checked_sub(final_token_amount)?;
        self.real_token_reserves = self.real_token_reserves.checked_sub(final_token_amount)?;

        self.virtual_sol_reserves = self.virtual_sol_reserves.checked_add(sol_amount)?;
        self.real_sol_reserves = self.real_sol_reserves.checked_add(sol_amount)?;

        Some(BuyResult {
            token_amount: final_token_amount as u64,
            sol_amount: sol_amount as u64,
        })
    }

    pub fn apply_sell(&mut self, token_amount: u128) -> Option<SellResult> {
        // Calculate price BEFORE updating reserves
        let sol_amount = self.get_sell_price(token_amount)?;

        // Now update the reserves after price calculation
        self.virtual_token_reserves = self.virtual_token_reserves.checked_add(token_amount)?;
        self.real_token_reserves = self.real_token_reserves.checked_add(token_amount)?;
        self.virtual_sol_reserves = self.virtual_sol_reserves.checked_sub(sol_amount)?;
        self.real_sol_reserves = self.real_sol_reserves.checked_sub(sol_amount)?;

        Some(SellResult {
            token_amount: token_amount as u64,
            sol_amount: sol_amount as u64,
        })
    }
    pub fn get_sell_price(&self, tokens: u128) -> Option<u128> {
        if tokens == 0 {
            return None;
        }

        // Use constant product formula (x*y=k) - same as buy operations
        // When selling tokens, we add them to the pool and remove SOL/base currency
        let product_of_reserves = self
            .virtual_sol_reserves
            .checked_mul(self.virtual_token_reserves)?;
        let new_virtual_token_reserves = self.virtual_token_reserves.checked_add(tokens)?;
        let new_virtual_sol_reserves =
            product_of_reserves.checked_div(new_virtual_token_reserves)?;
        let sol_received = self
            .virtual_sol_reserves
            .checked_sub(new_virtual_sol_reserves)?;

        Some(sol_received.min(self.real_sol_reserves))
    }
}

impl fmt::Display for AMM {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(
            f,
            "AMM {{ virtual_sol_reserves: {}, virtual_token_reserves: {}, real_sol_reserves: {}, real_token_reserves: {}, initial_virtual_token_reserves: {} }}",
            self.virtual_sol_reserves, self.virtual_token_reserves, self.real_sol_reserves, self.real_token_reserves, self.initial_virtual_token_reserves
        )
    }
}
