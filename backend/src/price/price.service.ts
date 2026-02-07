// pyth.service.ts
import { ErrorCode } from '@/common/constants/error-code.constant';
import { BusinessException } from '@/common/exceptions';
import { ChainType } from '@/common/types/enum';
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CurrencyType } from '@prisma/client';
import { PriceServiceConnection } from '@pythnetwork/price-service-client';
import BigNumber from 'bignumber.js';

import { SolPriceResponseDto } from './dto';

export type Price = {
  rawPrice: string;
  decimal: number;
};

export type PriceFeed = {
  sol: Price | null;
};

@Injectable()
export class PriceService {
  private readonly logger: Logger = new Logger(PriceService.name);
  private readonly priceServiceConnection: PriceServiceConnection;
  PRICE_CACHE_KEY = 'pyth-prices';
  ETH_USD_PRICE_ID =
    '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace';
  SOL_USD_PRICE_ID =
    '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d';

  // SONIC price API endpoints
  SONIC_ON_SONIC_API =
    'https://api.sega.so/api/mint/price?mints=mrujEYaN1oyQXDHeYNxBYpxWKVkQ2XsGxfznpifu4aL';
  SONIC_ON_SOLANA_API =
    'https://api.coingecko.com/api/v3/coins/solana/contract/SonicxvLud67EceaEzCLRnMTBqzYUUYNr93DBkBdDES';
  SONIC_SOLANA_MINT = 'SonicxvLud67EceaEzCLRnMTBqzYUUYNr93DBkBdDES';
  SONIC_DECIMAL_SCALE = 9; // SONIC token has 9 decimals

  constructor(@Inject(CACHE_MANAGER) private cacheManager: Cache) {
    this.priceServiceConnection = new PriceServiceConnection(
      'https://hermes.pyth.network',
    );
  }

  async getPrices(): Promise<PriceFeed> {
    const cached = await this.cacheManager.get<PriceFeed>(this.PRICE_CACHE_KEY);
    if (cached) {
      return cached;
    }

    const data: PriceFeed = {
      sol: null,
    };

    const solPrice = await this.getSolUSDPrice();
    if (solPrice) {
      data.sol = solPrice;
    }

    await this.cacheManager.set(this.PRICE_CACHE_KEY, data, 10 * 1000);

    return data;
  }

  public convertPrice(nativeTokenValue: BigNumber, price: Price): BigNumber {
    const actualPrice = this.getActualPrice(price);
    return nativeTokenValue.multipliedBy(actualPrice);
  }

  public revertPrice(usdValue: BigNumber, price: Price): BigNumber {
    const actualPrice = this.getActualPrice(price);
    return usdValue.dividedBy(actualPrice);
  }

  public getActualPrice(price: Price): BigNumber {
    const denominator = new BigNumber(10).pow(
      new BigNumber(price.decimal).abs(),
    );
    return new BigNumber(price.rawPrice).dividedBy(denominator);
  }

  /**
   * Get price by currency type
   * @param priceFeed - The price feed object
   * @param currencyType - The currency type (USDC only - returns 1:1 USD)
   * @param chainType - The chain type (ignored, kept for compatibility)
   * @returns The appropriate price for the currency
   */
  public getPriceByCurrencyType(
    priceFeed: PriceFeed,
    currencyType: CurrencyType,
    chainType?: ChainType,
  ): Price | null {
    switch (currencyType) {
      case CurrencyType.USDC:
        // USDC is pegged 1:1 to USD, return a price of 1.0
        return { rawPrice: '1000000', decimal: -6 }; // 1.0 with 6 decimal places
      default:
        throw new Error(`Unsupported currency type: ${currencyType}`);
    }
  }

  /**
   * Convert currency amount to USD using appropriate price
   * @param nativeTokenValue - The amount in native currency units
   * @param currencyType - The currency type
   * @param chainType - The chain type (for SONIC price routing)
   * @param priceFeed - Optional price feed (will fetch if not provided)
   * @returns USD value
   */
  public async convertCurrencyToUsd(
    nativeTokenValue: BigNumber,
    currencyType: CurrencyType,
    chainType?: ChainType,
    priceFeed?: PriceFeed,
  ): Promise<BigNumber> {
    const prices = priceFeed || (await this.getPrices());
    const price = this.getPriceByCurrencyType(prices, currencyType, chainType);

    if (!price) {
      throw new Error(`Price not available for currency type: ${currencyType}`);
    }

    return this.convertPrice(nativeTokenValue, price);
  }

  /**
   * Convert USD amount to native currency units
   * @param usdValue - The USD amount
   * @param currencyType - The target currency type
   * @param chainType - The chain type (for SONIC price routing)
   * @param priceFeed - Optional price feed (will fetch if not provided)
   * @returns Native currency amount
   */
  public async convertUsdToCurrency(
    usdValue: BigNumber,
    currencyType: CurrencyType,
    chainType?: ChainType,
    priceFeed?: PriceFeed,
  ): Promise<BigNumber> {
    const prices = priceFeed || (await this.getPrices());
    const price = this.getPriceByCurrencyType(prices, currencyType, chainType);

    if (!price) {
      throw new Error(`Price not available for currency type: ${currencyType}`);
    }

    return this.revertPrice(usdValue, price);
  }

  private async getSolUSDPrice(): Promise<Price | null> {
    // Get price for SOL
    const solPrices = await this.priceServiceConnection.getLatestPriceFeeds([
      this.SOL_USD_PRICE_ID,
    ]);
    if (solPrices.length > 0) {
      return {
        rawPrice: solPrices[0].getPriceUnchecked().price,
        decimal: solPrices[0].getPriceUnchecked().expo,
      };
    }
  }

  /**
   * 获取当前 SOL/USD 价格（供 API 调用）
   */
  async getSolPrice(): Promise<SolPriceResponseDto> {
    try {
      const priceFeed = await this.getPrices();

      if (!priceFeed.sol) {
        throw new BusinessException(ErrorCode.PRICE_NOT_AVAILABLE);
      }

      const actualPrice = this.getActualPrice(priceFeed.sol);

      return {
        price: actualPrice.toFixed(6),
        decimals: Math.abs(priceFeed.sol.decimal),
        rawPrice: priceFeed.sol.rawPrice,
        updatedAt: new Date(),
      };
    } catch (error) {
      if (error instanceof BusinessException) {
        throw error;
      }
      this.logger.error('Failed to get SOL price', error);
      throw new BusinessException(ErrorCode.PRICE_NOT_AVAILABLE);
    }
  }
}
