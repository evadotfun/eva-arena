import { HttpService } from '@nestjs/axios';
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { catchError, firstValueFrom } from 'rxjs';

import {
  GeckoTerminalCommonResponse,
  Token,
  TokenInfo,
  TradeDto,
} from './entity';
import {
  Aggregate,
  Interval,
  PoolOhlcvData,
  PoolOhlcvDataParam,
  Timeframe,
} from './entity/ohlcv.entity';

@Injectable()
export class GeckoTerminalService {
  private readonly logger = new Logger(GeckoTerminalService.name);
  private readonly baseUrl = 'https://api.geckoterminal.com/api/v2';
  private readonly defaultNetworkId = 'solana';

  constructor(
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    private readonly httpService: HttpService,
  ) {}

  async getToken(address: string): Promise<Token> {
    // Check cache
    const cacheKey = `token-${address}`;
    const cachedToken = await this.cacheManager.get<Token>(cacheKey);
    if (cachedToken) {
      return cachedToken;
    }

    const { data } = await firstValueFrom(
      this.httpService
        .get<GeckoTerminalCommonResponse<Token>>(
          `/networks/${this.defaultNetworkId}/tokens/${address}`,
          {
            headers: this.getHeaders(),
          },
        )
        .pipe(
          catchError((error) => {
            throw `Failed to get token: ${JSON.stringify(error.response.data)}`;
          }),
        ),
    );

    const token = data.data;

    // Cache token
    await this.cacheManager.set(cacheKey, token, 60 * 1000 * 5); // cache for 5 minutes

    return token;
  }

  async getTokenInfo(address: string): Promise<TokenInfo> {
    // Check cache
    const cacheKey = `token-info-${address}`;
    const cachedTokenInfo = await this.cacheManager.get<TokenInfo>(cacheKey);
    if (cachedTokenInfo) {
      return cachedTokenInfo;
    }

    const { data } = await firstValueFrom(
      this.httpService
        .get<GeckoTerminalCommonResponse<TokenInfo>>(
          `/networks/${this.defaultNetworkId}/tokens/${address}/info`,
          {
            headers: this.getHeaders(),
          },
        )
        .pipe(
          catchError((error) => {
            throw `Failed to get token info: ${JSON.stringify(error.response.data)}`;
          }),
        ),
    );

    const tokenInfo = data.data;

    // Cache token info
    await this.cacheManager.set(cacheKey, tokenInfo, 60 * 1000 * 5); // cache for 5 minutes

    return tokenInfo;
  }

  async getTradingHistories(
    poolAddress: string,
    tokenAddress: string,
  ): Promise<TradeDto[]> {
    // Check cache
    const cacheKey = `trading-histories-${poolAddress}-${tokenAddress}`;
    const cachedHistories = await this.cacheManager.get<TradeDto[]>(cacheKey);
    if (cachedHistories) {
      return cachedHistories;
    }

    const { data } = await firstValueFrom(
      this.httpService
        .get<GeckoTerminalCommonResponse<TradeDto[]>>(
          `/networks/${this.defaultNetworkId}/pools/${poolAddress}/trades`,
          {
            headers: this.getHeaders(),
            params: {
              token: tokenAddress,
            },
          },
        )
        .pipe(
          catchError((error) => {
            throw `Failed to get trading histories: ${error.response.data}`;
          }),
        ),
    );

    const histories = data.data;
    // Cache trading histories
    await this.cacheManager.set(cacheKey, histories, 60 * 1000 * 5); // cache for 5 minutes

    return histories;
  }

  async getOhlcvData(param: PoolOhlcvDataParam): Promise<PoolOhlcvData> {
    // Check cache
    const cacheKey = `ohlcv-${param.poolAddress}-${param.tokenAddress}-${param.interval}-${param.fromTimestamp}-${param.toTimestamp}`;
    const cachedData = await this.cacheManager.get<PoolOhlcvData>(cacheKey);
    if (cachedData) {
      return new PoolOhlcvData(cachedData);
    }

    let timeframe: Timeframe = 'day';
    let aggregate: Aggregate = 1;
    switch (param.interval) {
      case Interval.ONE_DAY:
        timeframe = 'day';
        aggregate = 1;
        break;
      case Interval.ONE_HOUR:
        timeframe = 'hour';
        aggregate = 1;
        break;
      case Interval.FIVE_MINUTES:
        timeframe = 'minute';
        aggregate = 5;
        break;
      case Interval.ONE_MINUTE:
        timeframe = 'minute';
        aggregate = 1;
        break;
      default:
        throw 'Unsupported interval';
    }

    const params = new URLSearchParams({
      token: param.tokenAddress,
      aggregate: aggregate.toString(),
      currency: 'usd',
    });

    const { data } = await firstValueFrom(
      this.httpService
        .get<
          GeckoTerminalCommonResponse<PoolOhlcvData>
        >(`/networks/${this.defaultNetworkId}/pools/${param.poolAddress}/ohlcv/${timeframe}?${params.toString()}`)
        .pipe(
          catchError((error) => {
            throw `Failed to get pool ohlcv data: ${JSON.stringify(error.response.data)}`;
          }),
        ),
    );

    // Cache ohlcv data
    await this.cacheManager.set(cacheKey, data, 60 * 1000 * 10); // cache for 10 minutes

    const result = new PoolOhlcvData(data.data);

    return result;
  }

  private getHeaders(): Record<string, string> {
    return {
      Accept: 'application/json;version=20230302',
    };
  }
}
