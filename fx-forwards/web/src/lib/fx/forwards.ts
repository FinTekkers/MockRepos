/**
 * Forward outrights and forward points by covered interest parity:
 *
 *   F = S × (1 + r_quote · d / basis_quote) / (1 + r_base · d / basis_base)
 *   points = (F − S) × pip factor
 *
 * d is calendar days from spot to the value date (negative for ON / TN,
 * which settle before spot), rates are simple annual rates as decimals,
 * and the basis is 360 (ACT/360) or 365 (ACT/365 for GBP, AUD, CAD). The
 * pip factor is 10,000, or 100 when the quote currency is JPY.
 *
 * Extend here: interpolate rates between tenors (a real curve, e.g.
 * bootstrapped from OIS), compounded rates for long dates, bid/ask points,
 * or points quoted from a market swap curve instead of derived from rates.
 */
import { dayCountBasis, pipFactor } from "./currencies";
import type { Close, Currency, DepositRates, Tenor } from "./types";

export function forwardOutright(
  spot: number,
  base: Currency,
  quote: Currency,
  rateBase: number,
  rateQuote: number,
  days: number
): number {
  const growQuote = 1 + (rateQuote * days) / dayCountBasis(quote);
  const growBase = 1 + (rateBase * days) / dayCountBasis(base);
  return (spot * growQuote) / growBase;
}

export function forwardPoints(outright: number, spot: number, quote: Currency): number {
  return (outright - spot) * pipFactor(quote);
}

/** The latest close on or before `date`, or undefined. */
export function closeOn(closes: Close[], date: string): Close | undefined {
  let found: Close | undefined;
  for (const c of closes) {
    if (c.date > date) break;
    found = c;
  }
  return found;
}

export interface RateUsed {
  /** Decimal, e.g. 0.0365 for 3.65%. */
  rate: number;
  /** Where it came from, for the page. */
  source: string;
}

/**
 * The deposit rate for `currency` at `tenor`. USD: the SOFR fixing on or
 * before the trade date, used flat for every tenor. Others: the
 * illustrative table, with ON also used for TN.
 */
export function depositRate(
  currency: Currency,
  tenor: Tenor,
  tradeDate: string,
  sofr: Close[],
  table: DepositRates
): RateUsed | undefined {
  if (currency === "USD") {
    const fix = closeOn(sofr, tradeDate);
    return fix && { rate: fix.close / 100, source: `SOFR ${fix.date}` };
  }
  const row = table.rates[currency];
  const pct = row?.[tenor] ?? (tenor === "TN" ? row?.ON : undefined);
  return pct === undefined ? undefined : { rate: pct / 100, source: "illustrative" };
}
