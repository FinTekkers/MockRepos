// Shared types for the portfolio-optimizer starter: the server load's payload.

/** One daily close, oldest first in every list. `date` is YYYY-MM-DD (UTC). */
export interface Close {
  date: string;
  close: number;
}

/** One ticker's recorded closes, or why they could not be read. */
export interface TickerHistory {
  ticker: string;
  closes: Close[];
  error?: string;
}

/** The latest recorded SOFR fixing (percent, ACT/360), or why it is missing. */
export interface RiskFree {
  date: string | null;
  sofrPercent: number | null;
  error?: string;
}

export interface OptPageData {
  series: TickerHistory[];
  riskFree: RiskFree;
}
