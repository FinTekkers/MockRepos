// Shared types for the corporate-actions starter.

/** One trading day, raw (unadjusted, as traded). `date` is YYYY-MM-DD. */
export interface Bar {
  date: string;
  close: number;
  volume: number;
}

/** A regular cash dividend or a special (one-off) dividend: `amount` per
 * share held at the close before `exDate`, paid on `payDate`. */
export interface CashDividend {
  kind: "cash" | "special";
  exDate: string;
  recordDate: string;
  payDate: string;
  amount: number;
}

/** A split: `ratio` new shares per old share. 3-for-1 → 3; a 1-for-4
 * reverse split → 0.25. */
export interface Split {
  kind: "split";
  exDate: string;
  ratio: number;
}

/** A spin-off: `ratio` shares of `spinTicker` per parent share, worth
 * `spinPrice` each on the ex-date (its first close). Distributed on
 * `payDate`. */
export interface SpinOff {
  kind: "spinoff";
  exDate: string;
  payDate: string;
  ratio: number;
  spinTicker: string;
  spinPrice: number;
}

export type Action = CashDividend | Split | SpinOff;

/** One action's backward adjustment. */
export interface FactorRow {
  exDate: string;
  kind: Action["kind"];
  description: string;
  /** Raw close on the trading day before the ex-date. */
  prevClose: number;
  /** Multiplies every price before the ex-date. */
  priceFactor: number;
  /** Multiplies every volume before the ex-date (splits only). */
  volumeFactor: number;
  /** The product of this and every later action's price factor: what a
   * price on the day before this ex-date is multiplied by. */
  cumulative: number;
  cumulativeVolume: number;
}

export interface AdjustedBar extends Bar {
  factor: number;
  volumeFactor: number;
  adjClose: number;
  adjVolume: number;
}

export interface IndexPoint {
  date: string;
  value: number;
}

/** A holding: `shares` bought at the close of `from`. */
export interface Holding {
  shares: number;
  from: string;
}

export interface Entitlement {
  date: string;
  /** "ex": the share count or entitlement is fixed; "pay": cash or shares arrive. */
  event: "ex" | "pay";
  kind: Action["kind"];
  description: string;
  sharesBefore: number;
  sharesAfter: number;
  /** Cash credited on this date (dividends on pay date; cash in lieu). */
  cash: number;
  /** Spin-off shares received (on the pay date). */
  spinShares: number;
  spinTicker?: string;
}

export interface CaPageData {
  security: { ticker: string; name: string; note: string };
  bars: AdjustedBar[];
  actions: Action[];
  factors: FactorRow[];
  totalReturn: IndexPoint[];
  holding: Holding;
  entitlements: Entitlement[];
  summary: {
    first: string;
    last: string;
    priceReturn: number;
    adjustedReturn: number;
    totalReturn: number;
    cashReceived: number;
    finalShares: number;
    spinShares: number;
  };
}
