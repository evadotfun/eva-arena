use anchor_lang::prelude::*;
use std::fmt;

#[derive(Debug, AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct BuyResult {
    pub token_amount: u64,
    pub usdc_amount: u64,
}

#[derive(Debug, AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct SellResult {
    pub token_amount: u64,
    pub usdc_amount: u64,
}

#[derive(Debug, AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct AMM {
    pub virtual_usdc_reserves: u128,
    pub virtual_token_reserves: u128,
    pub real_usdc_reserves: u128,
    pub real_token_reserves: u128,
    pub initial_virtual_token_reserves: u128,
}

impl AMM {
    pub fn new(
        virtual_usdc_reserves: u128,
        virtual_token_reserves: u128,
        real_usdc_reserves: u128,
        real_token_reserves: u128,
        initial_virtual_token_reserves: u128,
    ) -> Self {
        AMM {
            virtual_usdc_reserves,
            virtual_token_reserves,
            real_usdc_reserves,
            real_token_reserves,
            initial_virtual_token_reserves,
        }
    }

    pub fn get_buy_price(&self, tokens: u128) -> Option<u128> {
        if tokens == 0 || tokens > self.virtual_token_reserves {
            return None;
        }

        let product_of_reserves = self
            .virtual_usdc_reserves
            .checked_mul(self.virtual_token_reserves)?;
        let new_virtual_token_reserves = self.virtual_token_reserves.checked_sub(tokens)?;

        // Use proper ceiling division: only round up when there's a remainder
        let quotient = product_of_reserves.checked_div(new_virtual_token_reserves)?;
        let remainder = product_of_reserves.checked_rem(new_virtual_token_reserves)?;
        let new_virtual_usdc_reserves = if remainder > 0 {
            quotient.checked_add(1)?
        } else {
            quotient
        };

        let amount_needed = new_virtual_usdc_reserves.checked_sub(self.virtual_usdc_reserves)?;

        Some(amount_needed)
    }

    pub fn apply_buy(&mut self, token_amount: u128) -> Option<BuyResult> {
        let final_token_amount = if token_amount > self.real_token_reserves {
            self.real_token_reserves
        } else {
            token_amount
        };

        let usdc_amount = self.get_buy_price(final_token_amount)?;

        self.virtual_token_reserves = self
            .virtual_token_reserves
            .checked_sub(final_token_amount)?;
        self.real_token_reserves = self.real_token_reserves.checked_sub(final_token_amount)?;

        self.virtual_usdc_reserves = self.virtual_usdc_reserves.checked_add(usdc_amount)?;
        self.real_usdc_reserves = self.real_usdc_reserves.checked_add(usdc_amount)?;

        Some(BuyResult {
            token_amount: final_token_amount as u64,
            usdc_amount: usdc_amount as u64,
        })
    }

    pub fn apply_sell(&mut self, token_amount: u128) -> Option<SellResult> {
        // Calculate price BEFORE updating reserves
        let usdc_amount = self.get_sell_price(token_amount)?;

        // Now update the reserves after price calculation
        self.virtual_token_reserves = self.virtual_token_reserves.checked_add(token_amount)?;
        self.real_token_reserves = self.real_token_reserves.checked_add(token_amount)?;
        self.virtual_usdc_reserves = self.virtual_usdc_reserves.checked_sub(usdc_amount)?;
        self.real_usdc_reserves = self.real_usdc_reserves.checked_sub(usdc_amount)?;

        Some(SellResult {
            token_amount: token_amount as u64,
            usdc_amount: usdc_amount as u64,
        })
    }
    pub fn get_sell_price(&self, tokens: u128) -> Option<u128> {
        if tokens == 0 {
            return None;
        }

        // Use constant product formula (x*y=k) - same as buy operations
        // When selling tokens, we add them to the pool and remove USDC/base currency
        let product_of_reserves = self
            .virtual_usdc_reserves
            .checked_mul(self.virtual_token_reserves)?;
        let new_virtual_token_reserves = self.virtual_token_reserves.checked_add(tokens)?;
        let new_virtual_usdc_reserves =
            product_of_reserves.checked_div(new_virtual_token_reserves)?;
        let usdc_received = self
            .virtual_usdc_reserves
            .checked_sub(new_virtual_usdc_reserves)?;

        Some(usdc_received.min(self.real_usdc_reserves))
    }
}

impl fmt::Display for AMM {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(
            f,
            "AMM {{ virtual_usdc_reserves: {}, virtual_token_reserves: {}, real_usdc_reserves: {}, real_token_reserves: {}, initial_virtual_token_reserves: {} }}",
            self.virtual_usdc_reserves, self.virtual_token_reserves, self.real_usdc_reserves, self.real_token_reserves, self.initial_virtual_token_reserves
        )
    }
}
