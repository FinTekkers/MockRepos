// Shared types for the rebalancer starter.

/** One daily close, oldest first in every list. `date` is YYYY-MM-DD (UTC). */
export interface Close {
  date: string;
  close: number;
}

export interface Holding {
  ticker: string;
  quantity: number;
}

/** data/account.json: an illustrative account (holdings and cash). */
export interface Account {
  name: string;
  currency: string;
  holdings: Holding[];
  cash: number;
  note: string;
}

/** Absolute: |drift| in weight points; relative: |drift| / target. */
export type BandKind = "absolute" | "relative";

export interface Band {
  kind: BandKind;
  value: number;
}

/** data/targets.json: target weights and the rebalance settings. */
export interface Settings {
  /** ticker → weight of the invested part; the weights sum to 1. */
  targets: Record<string, number>;
  band: Band;
  /** Fraction of the whole account kept in cash. */
  cashBuffer: number;
  /** Trades worth less than this (account currency) are dropped. */
  minTrade: number;
}

export interface RebalPageData {
  account: Account;
  settings: Settings;
  /** ticker → recorded closes, oldest first. */
  closes: Record<string, Close[]>;
  errors: string[];
}
