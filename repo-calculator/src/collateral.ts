// Treasury collateral: coupon dates and accrued interest, in decimal.js.
//
// - Coupons are semiannual, generated back from maturity in 6-month steps;
//   a security maturing on a month end pays on month ends.
// - Accrued interest is actual/actual (ICMA): coupon/2 x days since the
//   last coupon / days in the coupon period, per 100 face.
// - Bills pay no coupon and accrue nothing (their price is the whole value).
//
// Extend here: odd first coupons (a new issue's short or long first period),
// TIPS (index ratio x real price) and FRNs.
import type { DateTime } from "luxon";
import { actualDays, addMonths, isMonthEnd } from "./dates.js";
import { Dec } from "./money.js";

export type Kind = "bill" | "note" | "bond";

export interface Collateral {
  cusip: string;
  kind: Kind;
  /** Annual coupon in percent (4.125 = 4 1/8 %); 0 for bills. */
  coupon: Dec;
  maturityDate: DateTime;
  /** Face (par) amount delivered as collateral, in dollars. */
  face: Dec;
}

/** The coupon dates on or before `to`, newest last, back to the first one after `from`. */
export function couponDates(c: Collateral, from: DateTime, to: DateTime): DateTime[] {
  if (c.kind === "bill" || c.coupon.isZero()) return [];
  const eom = isMonthEnd(c.maturityDate);
  const out: DateTime[] = [];
  for (let k = 0; ; k++) {
    const d = addMonths(c.maturityDate, -6 * k, eom);
    if (d <= from) break;
    if (d <= to) out.unshift(d);
  }
  return out;
}

/** The last coupon date on or before `date` and the next one after it. */
export function couponPeriod(c: Collateral, date: DateTime): { previous: DateTime; next: DateTime } {
  const eom = isMonthEnd(c.maturityDate);
  let k = 0;
  let next = c.maturityDate;
  let previous = addMonths(c.maturityDate, -6, eom);
  while (previous > date) {
    k++;
    next = previous;
    previous = addMonths(c.maturityDate, -6 * (k + 1), eom);
  }
  return { previous, next };
}

/** Accrued interest per 100 face on `date` (unrounded; 0 for bills). */
export function accruedPer100(c: Collateral, date: DateTime): Dec {
  if (c.kind === "bill" || c.coupon.isZero()) return new Dec(0);
  const { previous, next } = couponPeriod(c, date);
  const half = c.coupon.div(2);
  return half.mul(actualDays(previous, date)).div(actualDays(previous, next));
}

/** One coupon on `face`: coupon/2 per 100 face. */
export function couponAmount(c: Collateral): Dec {
  return c.coupon.div(2).div(100).mul(c.face);
}
