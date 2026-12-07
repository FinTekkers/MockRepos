// Money, rates and day counts. Every amount is a decimal.js Decimal;
// nothing goes through a JS float. Fees are rounded to cents half-up.
import Decimal from "decimal.js";
import { DateTime } from "luxon";
import { DayCountConventionProto, dayCount } from "../shared/ledger.js";
import { FeeError } from "./errors.js";

/** A private decimal.js constructor (40 significant digits), so the global one is untouched. */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;
export const ZERO = new Dec(0);

export const cents = (x: Decimal): Decimal => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** "1234.50": the JSON form of every amount. */
export const money = (x: Decimal): string => cents(x).toFixed(2);

/** The day-count conventions a management fee may accrue on (names of DayCountConventionProto). */
export const DAY_COUNTS = ["ACT_365_FIXED", "ACT_360"] as const;
export type DayCountName = (typeof DAY_COUNTS)[number];
export const basis = (name: DayCountName): number => (name === "ACT_365_FIXED" ? 365 : 360);

const utc = (d: string) => DateTime.fromISO(d, { zone: "utc" });

/** Days from start (excluded) to end (included), via ledger-models' dayCount. */
export function days(start: string, end: string, name: DayCountName = "ACT_365_FIXED"): number {
  return dayCount(DayCountConventionProto[name], utc(start), utc(end));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Strict "YYYY-MM-DD"; throws a 400 naming the field otherwise. */
export function parseDate(value: unknown, field: string): string {
  if (typeof value !== "string" || !ISO_DATE.test(value) || !utc(value).isValid) {
    throw new FeeError(400, `${field} must be a date as YYYY-MM-DD`);
  }
  return value;
}

/** A decimal from a string or number; throws a 400 naming the field. */
export function parseDecimal(value: unknown, field: string, opts: { min?: number; max?: number; minExclusive?: boolean } = {}): Decimal {
  if (typeof value !== "string" && typeof value !== "number") throw new FeeError(400, `${field} must be a number (a decimal string is best)`);
  let d: Decimal;
  try {
    d = new Dec(value);
  } catch {
    throw new FeeError(400, `${field} must be a number`);
  }
  if (!d.isFinite()) throw new FeeError(400, `${field} must be finite`);
  if (opts.min !== undefined && (opts.minExclusive ? d.lte(opts.min) : d.lt(opts.min))) {
    throw new FeeError(400, `${field} must be ${opts.minExclusive ? "greater than" : "at least"} ${opts.min}`);
  }
  if (opts.max !== undefined && d.gt(opts.max)) throw new FeeError(400, `${field} must be at most ${opts.max}`);
  return d;
}
