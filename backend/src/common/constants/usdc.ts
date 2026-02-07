/**
 * USDC Constants
 *
 * USDC 是 6 位小数的 SPL Token (不同于 SOL 的 9 位小数)
 */

// USDC 小数位数
export const USDC_DECIMALS = 6;

// 1 USDC = 1,000,000 原子单位
export const UNITS_PER_USDC = 1_000_000;

// USDC Mint 地址
// Mainnet: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
// Devnet: 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU
export const USDC_MINT_MAINNET = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDC_MINT_DEVNET = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';

// 最低 Gas 预留 (SOL)
export const MIN_GAS_SOL = 0.01;
export const MIN_GAS_LAMPORTS = 10_000_000; // 0.01 SOL in lamports
