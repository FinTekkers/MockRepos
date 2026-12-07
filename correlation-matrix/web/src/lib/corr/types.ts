// Shared types for the correlation starter: the server load's payload.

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

export interface CorrPageData {
  series: TickerHistory[];
}
