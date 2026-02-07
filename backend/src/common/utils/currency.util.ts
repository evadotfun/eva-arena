import { UNITS_PER_USDC, USDC_DECIMALS } from '../constants/usdc';

/**
 * USDC Currency Utilities
 *
 * 所有金额操作都使用 USDC (6 位小数)
 */

/**
 * Get the base unit conversion factor (1 USDC = 1,000,000 atomic units)
 */
export function getUnitsPerCurrency(): number {
  return UNITS_PER_USDC;
}

/**
 * Convert raw atomic units to human-readable USDC amount
 */
export function rawToReadable(rawAmount: number | string | bigint): number {
  const amount =
    typeof rawAmount === 'string'
      ? parseInt(rawAmount)
      : typeof rawAmount === 'bigint'
        ? Number(rawAmount)
        : rawAmount;
  return amount / UNITS_PER_USDC;
}

/**
 * Convert human-readable USDC amount to raw atomic units
 */
export function readableToRaw(readableAmount: number): number {
  return Math.floor(readableAmount * UNITS_PER_USDC);
}

/**
 * Get currency symbol
 */
export function getCurrencySymbol(): string {
  return 'USDC';
}

/**
 * Get currency decimals
 */
export function getCurrencyDecimals(): number {
  return USDC_DECIMALS;
}

/**
 * Format USDC amount for display
 */
export function formatCurrencyAmount(
  amount: number,
  decimals: number = 2,
): string {
  return `${amount.toFixed(decimals)} USDC`;
}

/**
 * Convert raw atomic units to USD value
 * Since USDC = $1.00, this is the same as rawToReadable
 */
export function rawToUsd(rawAmount: number | string | bigint): number {
  return rawToReadable(rawAmount);
}

/**
 * Convert USD value to raw atomic units
 * Since USDC = $1.00, this is the same as readableToRaw
 */
export function usdToRaw(usdAmount: number): number {
  return readableToRaw(usdAmount);
}

/**
 * Format raw atomic units as USD string
 */
export function formatRawAsUsd(
  rawAmount: number | string | bigint,
  decimals: number = 2,
): string {
  const usdValue = rawToUsd(rawAmount);
  return `$${usdValue.toFixed(decimals)}`;
}
