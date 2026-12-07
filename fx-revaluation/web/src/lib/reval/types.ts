/**
 * Shared shapes for the FX revaluation starter. Dates are ISO calendar
 * dates ("YYYY-MM-DD"), treated as UTC days: no time zones, no times.
 */

/** One daily close: the date it is stamped with and the value. */
export interface Close {
  date: string;
  close: number;
}

/** The currencies the book holds. USD is the base (reporting) currency. */
export const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const BASE_CURRENCY: Currency = "USD";

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

/** A recorded USD pair's daily history, as the server load returns it.
 * `pair` is the market quote, e.g. "EUR/USD" (USD per 1 EUR) or "USD/JPY"
 * (JPY per 1 USD): `close` units of `quote` per one unit of `base`. */
export interface PairHistory {
  pair: string;
  base: Currency;
  quote: Currency;
  closes: Close[];
  /** Set when the read failed; closes is then []. */
  error?: string;
}

/** One holding. Cash has price 1 in its own currency; a security has a
 * local price per unit in data/local-prices.json. */
export interface Position {
  id: string;
  name: string;
  currency: Currency;
  kind: "cash" | "security";
  /** Units held (cash: the amount in `currency`). Held constant: the
   * starter has no trades. */
  quantity: number;
}

/** data/book.json: the illustrative book (not a real portfolio). */
export interface Book {
  illustrative: true;
  note: string;
  baseCurrency: "USD";
  positions: Position[];
}

/** data/local-prices.json: synthetic local prices (not market data), one
 * array per security id, aligned with `dates`. */
export interface LocalPrices {
  illustrative: true;
  note: string;
  seed: number;
  dates: string[];
  prices: Record<string, number[]>;
}

/** The page's server load result (src/lib/server/reval.ts). */
export interface RevalPageData {
  pairs: PairHistory[];
  book: Book;
  localPrices: LocalPrices;
  /** The earliest and latest FX close dates: the date pickers' bounds. */
  earliestDate: string | null;
  latestDate: string | null;
}
