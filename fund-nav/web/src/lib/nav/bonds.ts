// Treasury coupon schedule and accrued interest (the fund's accrued income).
//
// US Treasury notes and bonds pay half the annual coupon every six months,
// on the maturity day's day-of-month; a note maturing on a month end pays on
// month ends (30 Nov -> 31 May). Accrued interest is actual/actual (ICMA):
// face x coupon/2 x days since the last coupon / days in the coupon period.
// Accrual here runs to the NAV date itself (not to T+1 settlement), and a
// coupon falling on a weekend is received on the next NAV date.
// Extend here: T+1 settlement accrual, TIPS (indexed principal), FRNs,
// ex-dividend periods for non-US bonds.
import type { BondHolding } from "./types";
import { Dec, ZERO, addMonths, daysBetween, isMonthEnd, type Dec as D } from "./money";

/** The coupon dates around `date`: last <= date < next. */
export function couponPeriod(bond: BondHolding, date: string): { last: string; next: string } {
  if (date >= bond.maturity) throw new Error(`${bond.id} matured on ${bond.maturity}`);
  const eom = isMonthEnd(bond.maturity);
  let k = 0;
  let next = bond.maturity;
  let last = addMonths(bond.maturity, -6, eom);
  while (last > date) {
    k += 1;
    next = last;
    last = addMonths(bond.maturity, -6 * (k + 1), eom);
  }
  return { last, next };
}

/** One coupon payment: face x coupon / 2 (unrounded; amounts are rounded where they hit cash). */
export const couponAmount = (bond: BondHolding): D => new Dec(bond.face).mul(bond.coupon).div(2);

/** Accrued interest on `date`, ACT/ACT ICMA, unrounded. Zero on a coupon date. */
export function accruedInterest(bond: BondHolding, date: string): D {
  const { last, next } = couponPeriod(bond, date);
  const accrued = daysBetween(last, date);
  if (accrued === 0) return ZERO;
  return couponAmount(bond).mul(accrued).div(daysBetween(last, next));
}

/** Coupon dates after `from` and on or before `to` (both YYYY-MM-DD). */
export function couponsBetween(bond: BondHolding, from: string, to: string): string[] {
  const out: string[] = [];
  if (to <= from) return out;
  const eom = isMonthEnd(bond.maturity);
  for (let k = 0; ; k++) {
    const d = addMonths(bond.maturity, -6 * k, eom);
    if (d <= from) break;
    if (d <= to) out.push(d);
  }
  return out.reverse();
}
