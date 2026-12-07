/**
 * Treasury coupon period and accrued interest, in decimal.js.
 *
 * - Coupons are semiannual, generated back from maturity in 6-month steps;
 *   a security maturing on a month end pays on month ends.
 * - Accrued interest: actual/actual (ICMA), coupon/2 x days since the last
 *   coupon / days in the period, per 100 face. Bills accrue nothing.
 *
 * Extend here: odd first coupons, TIPS (index ratio) and FRNs.
 */
import Decimal from "decimal.js";
import { addMonths, daysBetween, isMonthEnd } from "./dates";
import type { Treasury } from "./types";

/** A private decimal.js constructor (40 digits, half-up), so the global one is untouched. */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;

/** The last coupon date on or before `date` and the next one after it. */
export function couponPeriod(t: Treasury, date: string): { previous: string; next: string } {
  const eom = isMonthEnd(t.maturityDate);
  let k = 1;
  let next = t.maturityDate;
  let previous = addMonths(t.maturityDate, -6, eom);
  while (daysBetween(previous, date) < 0) {
    next = previous;
    previous = addMonths(t.maturityDate, -6 * ++k, eom);
  }
  return { previous, next };
}

/** Accrued interest per 100 face on `date` (unrounded; 0 for bills). */
export function accruedPer100(t: Treasury, date: string): Dec {
  if (t.kind === "bill" || !t.coupon) return new Dec(0);
  const { previous, next } = couponPeriod(t, date);
  return new Dec(t.coupon).div(2).mul(daysBetween(previous, date)).div(daysBetween(previous, next));
}
