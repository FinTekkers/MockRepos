/** One daily close, as the page reads it from Price.Search. */
export interface Close {
  date: string;
  close: number;
}

/** An external cash flow: positive is a deposit, negative a withdrawal. */
export interface Flow {
  date: string;
  amount: number;
  note?: string;
}

/** A trade at that day's recorded close: positive quantity buys, negative sells. */
export interface Trade {
  date: string;
  ticker: string;
  quantity: number;
}

/** The synthetic portfolio in data/portfolio.json, validated. */
export interface Portfolio {
  name: string;
  currency: string;
  inception: string;
  benchmark: string;
  tickers: string[];
  flows: Flow[];
  trades: Trade[];
}

/** What the server load returns. */
export interface PerfPageData {
  portfolio: Portfolio;
  /** Every recorded close per ticker (and the benchmark), oldest first. */
  closes: Record<string, Close[]>;
  /** Tickers that could not be loaded. */
  errors: string[];
}
