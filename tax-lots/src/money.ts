// Money and quantities in decimal.js (40 significant digits). Amounts are
// rounded to cents half-up only where they are reported or booked; no amount
// goes through a JS float.
import Decimal from "decimal.js";
import { TaxLotError } from "./errors.js";

export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;
export const ZERO = new Dec(0);

export const cents = (d: Dec): Dec => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const money = (d: Dec): string => cents(d).toFixed(2);
/** Per-share amounts (average cost, cost per share) to 4 places. */
export const perShare = (d: Dec): string => d.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
export const qty = (d: Dec): string => d.toString();
export const sum = (xs: Dec[]): Dec => xs.reduce((a, b) => a.plus(b), ZERO);

/** Parses a decimal string or number; throws a 400 naming the field. */
export function parseDecimal(value: unknown, field: string, opts: { positive?: boolean; min0?: boolean } = {}): Dec {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new TaxLotError(400, `${field} must be a decimal number`);
  }
  let d: Dec;
  try {
    d = new Dec(value);
  } catch {
    throw new TaxLotError(400, `${field} must be a decimal number`);
  }
  if (!d.isFinite()) throw new TaxLotError(400, `${field} must be a decimal number`);
  if (opts.positive && d.lte(0)) throw new TaxLotError(400, `${field} must be greater than 0`);
  if (opts.min0 && d.lt(0)) throw new TaxLotError(400, `${field} must be 0 or more`);
  return d;
}

/**
 * Splits a cent amount across weights so the parts are whole cents and add
 * up to the total exactly: each part is rounded pro rata and the last part
 * takes the remainder.
 */
export function allocate(total: Dec, weights: Dec[]): Dec[] {
  const all = sum(weights);
  const parts: Dec[] = [];
  let used = ZERO;
  weights.forEach((w, i) => {
    const part = i === weights.length - 1 ? cents(total).minus(used) : cents(total.times(w).div(all));
    parts.push(part);
    used = used.plus(part);
  });
  return parts;
}
