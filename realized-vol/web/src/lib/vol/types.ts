// Shared types for the realized-vol starter: the server load's payload.

/** One daily close, oldest first in every list. `date` is YYYY-MM-DD (UTC). */
export interface Close {
  date: string;
  close: number;
}

/** One ticker's recorded closes, or why they could not be read. */
export interface TickerHistory {
  ticker: string;
  /** Periods per year used to annualise: 252 (exchange-traded), 365 (BTCUSD). */
  periodsPerYear: number;
  closes: Close[];
  error?: string;
}

export interface VolPageData {
  series: TickerHistory[];
}
