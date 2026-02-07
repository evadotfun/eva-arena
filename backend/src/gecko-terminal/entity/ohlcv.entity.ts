export enum Interval {
  ONE_MINUTE = '1',
  FIVE_MINUTES = '5',
  ONE_HOUR = '60',
  ONE_DAY = '1D',
}

export class PoolOhlcvDataParam {
  tokenAddress: string;
  poolAddress: string;
  interval: Interval;
  fromTimestamp: number;
  toTimestamp: number;
}

export type Timeframe = 'day' | 'hour' | 'minute';
export type HourTimeframeAggregate = 1 | 4 | 12;
export type MinuteTimeframeAggregate = 1 | 5 | 15;
export type Aggregate = HourTimeframeAggregate | MinuteTimeframeAggregate;

export class PoolOhlcvData {
  id: string;
  type: string;
  attributes: OhlcvAttributes;

  constructor(data: any) {
    this.id = data.id;
    this.type = data.type;
    this.attributes = new OhlcvAttributes(data.attributes);
  }
}

export class OhlcvAttributes {
  ohlcv_list_raw: number[];
  ohlcv_list: OhlcvEntry[];

  constructor(attributes: any) {
    this.ohlcv_list = attributes.ohlcv_list.map(
      (entry: number[]) => new OhlcvEntry(entry),
    );
  }
}

export class OhlcvEntry {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;

  constructor(ohlcv: number[]) {
    this.timestamp = ohlcv[0];
    this.open = ohlcv[1];
    this.high = ohlcv[2];
    this.low = ohlcv[3];
    this.close = ohlcv[4];
    this.volume = ohlcv[5];
  }
}
