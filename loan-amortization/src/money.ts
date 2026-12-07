// Money and day-count arithmetic. Every amount is a decimal.js Decimal;
// nothing goes through a JS float. Amounts are rounded to cents half-up.
import Decimal from "decimal.js";
import type { DateTime } from "luxon";
import { DayCountConventionProto, dayCount } from "../shared/ledger.js";

/** A private decimal.js constructor (40 significant digits), so the global one is untouched. */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;

export const ZERO = new Dec(0);

/** Rounds to cents, half-up. */
export function cents(x: Decimal): Decimal {
  return x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** "1234.50": the JSON form of every amount. */
export function money(x: Decimal): string {
  return cents(x).toFixed(2);
}

/** The day-count conventions a loan may use (names of DayCountConventionProto). */
export const DAY_COUNTS = ["THIRTY_360_US", "ACT_360", "ACT_365_FIXED"] as const;
export type DayCountName = (typeof DAY_COUNTS)[number];

/** Days in the year for the convention's year fraction. */
export function basis(name: DayCountName): number {
  return name === "ACT_365_FIXED" ? 365 : 360;
}

/** Days from start (excluded) to end (included), via ledger-models' dayCount. */
export function days(name: DayCountName, start: DateTime, end: DateTime): number {
  return dayCount(DayCountConventionProto[name], start, end);
}

/**
 * Simple interest on balance from start to end: balance x rate x days / basis,
 * rounded to cents. This is how private loans charge each period and how
 * every payoff quote accrues.
 */
export function accrue(
  balance: Decimal,
  annualRate: Decimal,
  name: DayCountName,
  start: DateTime,
  end: DateTime
): Decimal {
  return cents(balance.mul(annualRate).mul(days(name, start, end)).div(basis(name)));
}

/** One day's interest on balance (balance x rate / basis), unrounded. */
export function perDiem(balance: Decimal, annualRate: Decimal, name: DayCountName): Decimal {
  return balance.mul(annualRate).div(basis(name));
}
