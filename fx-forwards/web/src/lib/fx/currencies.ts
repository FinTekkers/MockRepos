/**
 * Per-currency conventions: the money-market day-count basis, the pip
 * factor, the spot lag and the market's quoting order. Plain lookups.
 *
 * Extend here: more currencies (add them to CURRENCIES in types.ts first),
 * T+1 pairs beyond USD/CAD (USD/TRY, USD/PHP, USD/RUB…), and per-pair pip
 * conventions if you add currencies quoted to fewer decimals.
 */
import type { Currency } from "./types";

export interface CurrencyInfo {
  name: string;
  /** The financial centre whose holidays govern settlement. */
  centre: string;
  /** Money-market day count: ACT/360 or ACT/365 (Fixed). */
  basis: 360 | 365;
}

export const CURRENCY_INFO: Record<Currency, CurrencyInfo> = {
  USD: { name: "US dollar", centre: "New York", basis: 360 },
  EUR: { name: "Euro", centre: "TARGET", basis: 360 },
  GBP: { name: "Pound sterling", centre: "London", basis: 365 },
  JPY: { name: "Japanese yen", centre: "Tokyo", basis: 360 },
  CHF: { name: "Swiss franc", centre: "Zurich", basis: 360 },
  CAD: { name: "Canadian dollar", centre: "Toronto", basis: 365 },
  AUD: { name: "Australian dollar", centre: "Sydney", basis: 365 },
};

/** The day-count denominator: 365 for GBP, AUD and CAD, else 360. */
export function dayCountBasis(currency: Currency): 360 | 365 {
  return CURRENCY_INFO[currency].basis;
}

/** Points per unit of price: 100 when the quote currency is JPY, else
 * 10,000 (one pip is 0.01 JPY or 0.0001 of anything else). */
export function pipFactor(quote: Currency): number {
  return quote === "JPY" ? 100 : 10_000;
}

/** Business days from trade to spot: 1 for USD/CAD (either way round),
 * else 2. */
export function spotLag(base: Currency, quote: Currency): 1 | 2 {
  const pair = [base, quote].sort().join("/");
  return pair === "CAD/USD" ? 1 : 2;
}

/** The usual market priority for which currency is the base. */
export const MARKET_PRIORITY: readonly Currency[] = [
  "EUR",
  "GBP",
  "AUD",
  "USD",
  "CAD",
  "CHF",
  "JPY",
];

/** The pair in the market's usual quoting order, e.g. (JPY, EUR) gives
 * ["EUR", "JPY"]. */
export function marketPair(a: Currency, b: Currency): [Currency, Currency] {
  return MARKET_PRIORITY.indexOf(a) <= MARKET_PRIORITY.indexOf(b) ? [a, b] : [b, a];
}
