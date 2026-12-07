// Shared types for the VaR starter: the server load's payload and the
// view model $lib/var/risk builds from it.

/** One daily close, oldest first in every list. `date` is YYYY-MM-DD (UTC). */
export interface Close {
  date: string;
  close: number;
}

/** One line of data/portfolio.json. */
export interface Holding {
  ticker: string;
  /** Units held: shares, or coins for BTCUSD. */
  quantity: number;
}

/** data/portfolio.json: an illustrative book, not anyone's real holdings. */
export interface Portfolio {
  name: string;
  illustrative: boolean;
  note: string;
  holdings: Holding[];
}

/** One ticker's recorded closes, or why they could not be read. */
export interface TickerHistory {
  ticker: string;
  closes: Close[];
  error?: string;
}

export interface VarPageData {
  portfolio: Portfolio;
  series: TickerHistory[];
}
