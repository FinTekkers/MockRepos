/**
 * FX spot to the base currency (USD), handling the market's quote
 * conventions. The recorded pairs are quoted the way the market quotes
 * them, so some have USD as the quote currency and some as the base:
 *
 *   EUR/USD, GBP/USD, AUD/USD   rate = USD per 1 unit  → USD per unit = rate
 *   USD/JPY, USD/CHF, USD/CAD   rate = units per 1 USD → USD per unit = 1 / rate
 *
 * Getting this the wrong way round is the classic revaluation bug: a JPY
 * position multiplied by 158.34 instead of divided by it is 25,000 times
 * too big.
 *
 * Extend here: more currencies (a pair for each, recorded and added to
 * FX_PAIRS in src/lib/server/reval.ts), a non-USD base currency (divide by
 * the base's USD-per-unit as a cross), or WM/Reuters 4pm fixings in place
 * of the recorded closes.
 */
import type { Close, Currency, PairHistory } from "./types";

/** The close on `date`, or the latest one before it; null if none. Closes
 * are oldest first. A close after `date` is never used. */
export function closeOn(closes: Close[], date: string): Close | null {
  let lo = 0;
  let hi = closes.length - 1;
  let found: Close | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (closes[mid].date <= date) {
      found = closes[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** "USD/JPY" → { base: "USD", quote: "JPY" }. */
export function parsePair(pair: string): { base: string; quote: string } {
  const m = /^([A-Z]{3})\/([A-Z]{3})$/.exec(pair);
  if (!m) throw new Error(`Not a currency pair: ${pair}`);
  return { base: m[1], quote: m[2] };
}

/** USD per one unit of `currency`, from that currency's USD pair quoted as
 * `base`/`quote` at `rate`. See the file comment. */
export function usdPerUnit(
  currency: Currency,
  pair: { base: string; quote: string },
  rate: number
): number {
  if (!(rate > 0) || !Number.isFinite(rate)) throw new Error(`Unusable rate ${rate}`);
  if (pair.base === currency && pair.quote === "USD") return rate;
  if (pair.base === "USD" && pair.quote === currency) return 1 / rate;
  throw new Error(`${pair.base}/${pair.quote} is not ${currency}'s USD pair`);
}

/** Whether the pair has USD as the base, so USD per unit = 1 / rate. */
export const isInverted = (pair: { base: string }) => pair.base === "USD";

/** How a currency was converted on one date. */
export interface FxFix {
  currency: Currency;
  /** USD per one unit of `currency`. */
  usdPerUnit: number;
  /** The pair used, as quoted ("USD/JPY"); null for USD itself. */
  pair: string | null;
  /** The quoted rate; 1 for USD. */
  quoted: number;
  /** True when usdPerUnit = 1 / quoted. */
  inverted: boolean;
  /** The close date used (may be before the asked date: a stale close). */
  date: string;
}

export class FxMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FxMissingError";
  }
}

/** `currency`'s USD-per-unit on `date` (the close on or before it). */
export function fxOn(pairs: PairHistory[], currency: Currency, date: string): FxFix {
  if (currency === "USD") {
    return { currency, usdPerUnit: 1, pair: null, quoted: 1, inverted: false, date };
  }
  const p = pairs.find(
    (x) =>
      (x.base === currency && x.quote === "USD") || (x.base === "USD" && x.quote === currency)
  );
  if (!p) throw new FxMissingError(`No USD pair for ${currency}`);
  const c = closeOn(p.closes, date);
  if (!c) throw new FxMissingError(`No ${p.pair} close on or before ${date}`);
  return {
    currency,
    usdPerUnit: usdPerUnit(currency, p, c.close),
    pair: p.pair,
    quoted: c.close,
    inverted: isInverted(p),
    date: c.date,
  };
}

/** "USD/JPY 158.34 → 1 ÷ 158.34" style description of a fix. */
export function describeFix(f: FxFix): string {
  if (!f.pair) return "USD (base currency)";
  return f.inverted ? `1 ÷ ${f.pair} ${f.quoted}` : `${f.pair} ${f.quoted}`;
}
