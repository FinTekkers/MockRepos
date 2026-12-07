/**
 * Cross rates from USD pairs. Every currency is valued in USD through its
 * recorded USD pair, then
 *
 *   BASE/QUOTE = (USD per 1 BASE) ÷ (USD per 1 QUOTE)
 *
 * where USD per 1 X is 1 for USD, the rate for an X/USD pair (EUR/USD,
 * GBP/USD, AUD/USD) and 1 ÷ the rate for a USD/X pair (USD/JPY, USD/CHF,
 * USD/CAD). So EUR/JPY = EUR/USD × USD/JPY, EUR/GBP = EUR/USD ÷ GBP/USD,
 * and USD/EUR = 1 ÷ EUR/USD.
 *
 * Extend here: bid/ask (a cross's bid uses one leg's bid and the other's
 * bid or ask depending on the leg's direction), or a direct cross quote
 * when the data has one.
 */
import type { Currency, UsdPairRate } from "./types";

export interface CrossRate {
  base: Currency;
  quote: Currency;
  rate: number;
  /** The recorded pairs used, as quoted. */
  legs: UsdPairRate[];
  /** How the rate was built from the legs, e.g. "EUR/USD × USD/JPY". */
  formula: string;
}

export class CrossRateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrossRateError";
  }
}

const label = (p: { base: string; quote: string }) => `${p.base}/${p.quote}`;

/** X's USD pair among `pairs`, or an error. */
function usdLeg(currency: Currency, pairs: UsdPairRate[]): UsdPairRate {
  const leg = pairs.find(
    (p) =>
      (p.base === currency && p.quote === "USD") ||
      (p.base === "USD" && p.quote === currency)
  );
  if (!leg) throw new CrossRateError(`No USD pair for ${currency}`);
  if (!(leg.rate > 0)) throw new CrossRateError(`${label(leg)} has no usable rate`);
  return leg;
}

/** BASE/QUOTE from the USD pairs; see the file comment. */
export function crossRate(
  base: Currency,
  quote: Currency,
  pairs: UsdPairRate[]
): CrossRate {
  if (base === quote) throw new CrossRateError(`${base}/${quote} is not a pair`);
  const numerator: UsdPairRate[] = [];
  const denominator: UsdPairRate[] = [];
  let rate = 1;

  if (base !== "USD") {
    const leg = usdLeg(base, pairs);
    // USD per 1 BASE.
    if (leg.quote === "USD") {
      rate *= leg.rate;
      numerator.push(leg);
    } else {
      rate /= leg.rate;
      denominator.push(leg);
    }
  }
  if (quote !== "USD") {
    const leg = usdLeg(quote, pairs);
    // ÷ USD per 1 QUOTE.
    if (leg.quote === "USD") {
      rate /= leg.rate;
      denominator.push(leg);
    } else {
      rate *= leg.rate;
      numerator.push(leg);
    }
  }

  const num = numerator.map(label).join(" × ") || "1";
  const den = denominator.map(label).join(" × ");
  const formula = !den
    ? num
    : `${num} ÷ ${denominator.length > 1 ? `(${den})` : den}`;
  return { base, quote, rate, legs: [...numerator, ...denominator], formula };
}
