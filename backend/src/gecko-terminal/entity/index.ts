export class Attributes {
  name: string;
  address: string;
  symbol: string;
  decimals: number;
  total_supply: string;
  coingecko_coin_id: string;
  price_usd: string;
  fdv_usd: string;
  total_reserve_in_usd: string;
  volume_usd: {
    h24: string;
  };
  market_cap_usd: string;
}

export class Token {
  id: string;
  type: string;
  attributes: Attributes;
  relationships: any;
}

export class TokenInfo {
  id: string;
  type: string;
  attributes: TokenInfoAttributes;
  relationships: any;
}

export class TokenInfoAttributes {
  name: string;
  address: string;
  symbol: string;
  decimals?: number;
  coingecko_coin_id?: string;
  image_url?: string;
  websites: string[];
  description?: string;
  discord_url?: string;
  telegram_handle?: string;
  twitter_handle?: string;
  categories?: string[];
  gt_category_ids?: string[];
  gt_score?: number;
  metadata_updated_at?: string;
}

export class TradeDto {
  id: string;
  type: string;
  attributes: TradeAttributesDto;
}

export class TradeAttributesDto {
  block_number: number;
  tx_hash: string;
  tx_from_address: string;
  from_token_amount: string;
  to_token_amount: string;
  price_from_in_currency_token: string;
  price_to_in_currency_token: string;
  price_from_in_usd: string;
  price_to_in_usd: string;
  block_timestamp: string;
  kind: string;
  volume_in_usd: string;
  from_token_address: string;
  to_token_address: string;
}

export class GeckoTerminalCommonResponse<T> {
  data: T;
}
