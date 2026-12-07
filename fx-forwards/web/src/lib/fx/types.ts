/**
 * Shared shapes for the FX starter. Dates are ISO calendar dates
 * ("YYYY-MM-DD"), always treated as UTC days: no time zones, no times.
 */

/** One daily close: the date it is stamped with and the value. */
export interface Close {
  date: string;
  close: number;
}

/** The currencies this starter covers. Extend here: add a code, its
 * entry in CURRENCY_INFO (currencies.ts), a holiday list in data/holidays/
 * and a row in data/deposit-rates.json. */
export const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

/** A recorded USD pair as the market quotes it, e.g. EUR/USD or USD/JPY:
 * `rate` units of `quote` per one unit of `base`. One of the two is USD. */
export interface UsdPairRate {
  base: Currency;
  quote: Currency;
  rate: number;
  /** The close date the rate comes from. */
  date: string;
}

/** A recorded USD pair's daily history, as the server load returns it. */
export interface PairHistory {
  /** "EUR/USD" etc.: the FX_SPOT security's EXCH_TICKER. */
  pair: string;
  base: Currency;
  quote: Currency;
  closes: Close[];
  /** Set when the read failed; closes is then []. */
  error?: string;
}

/** One holiday: a weekday on which the calendar is closed. */
export interface Holiday {
  date: string;
  name: string;
}

/** A holiday calendar file (data/holidays/<CCY>.json). */
export interface HolidayCalendar {
  currency: Currency;
  /** e.g. "New York (Federal Reserve)". */
  centre: string;
  /** What the list is built from. */
  source: string;
  /** First and last year covered; outside them only weekends are known. */
  from: number;
  to: number;
  holidays: Holiday[];
}

export type HolidayCalendars = Record<Currency, HolidayCalendar>;

/** The tenors the tenor table shows. */
export const TENORS = ["ON", "TN", "1W", "1M", "2M", "3M", "6M", "1Y"] as const;
export type Tenor = (typeof TENORS)[number];

export function isTenor(value: unknown): value is Tenor {
  return typeof value === "string" && (TENORS as readonly string[]).includes(value);
}

/** data/deposit-rates.json: illustrative (not market) deposit rates, in
 * percent, per currency and tenor. USD is not in it: USD uses SOFR. */
export interface DepositRates {
  illustrative: true;
  note: string;
  /** percent per annum, simple, on the currency's money-market basis. */
  rates: Partial<Record<Currency, Partial<Record<Tenor, number>>>>;
}

/** The page's server load result (src/lib/server/fx.ts). */
export interface FxPageData {
  pairs: PairHistory[];
  sofr: { closes: Close[]; error?: string };
  holidays: HolidayCalendars;
  depositRates: DepositRates;
  /** The latest close date across the pairs: the default trade date. */
  latestDate: string | null;
  /** The earliest close date across the pairs. */
  earliestDate: string | null;
}
