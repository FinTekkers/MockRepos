// Money arithmetic. Every amount is a decimal.js Decimal; nothing goes
// through a JS float. Cash amounts are rounded to cents half-up.
import Decimal from "decimal.js";

/** A private decimal.js constructor (40 significant digits), so the global one is untouched. */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;

export const ZERO = new Dec(0);

/** Rounds to cents, half-up. */
export function cents(x: Decimal): Decimal {
  return x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** "1234.50": the JSON form of every cash amount. */
export function money(x: Decimal): string {
  return cents(x).toFixed(2);
}

/** A price or rate to `dp` places (half-up), as a string: "94.221128". */
export function fixed(x: Decimal, dp: number): string {
  return x.toDecimalPlaces(dp, Decimal.ROUND_HALF_UP).toFixed(dp);
}
