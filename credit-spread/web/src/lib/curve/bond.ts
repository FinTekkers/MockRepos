/**
 * MockRepos credit-spread: copied from yield-curve/web/src/lib/curve/ unchanged.
 *
 * Price → yield for one Treasury, the way the market quotes it.
 *
 * - Coupon schedule: semiannual, generated back from maturity in 6-month
 *   steps; a security maturing on a month end pays on month ends
 *   (31 Oct → 30 Apr → 31 Oct).
 * - Accrued interest: actual/actual (ICMA), coupon/2 × days since the last
 *   coupon / days in the period.
 * - Notes and bonds: street-convention yield to maturity, semiannual
 *   compounding with a fractional first period w = days to next coupon /
 *   days in the period:  dirty = Σ CF_k / (1 + y/2)^(w + k − 1).
 * - Bills: Treasury's bond-equivalent yield (simple interest up to half a
 *   year, the quadratic formula beyond), and the bank discount rate.
 *
 * Settlement is the price date itself (FedInvest prices are end of day),
 * not T+1. Rates are decimals (0.045 = 4.5 %); prices are per 100 face.
 *
 * Extend here: T+1 settlement on the SIFMA calendar, odd first coupons
 * (a new issue's long or short first period), the money-market yield in
 * the final coupon period, and 366-day years for bills spanning 29 Feb.
 */
import { addMonths, daysBetween, isMonthEnd } from "./dates";
import type { Treasury } from "./types";

export interface CashFlow {
  date: string;
  amount: number;
}

export interface Schedule {
  /** The last coupon date on or before settlement. */
  previous: string;
  /** Every remaining payment: coupons, and coupon + 100 at maturity. */
  flows: CashFlow[];
}

/** The coupon dates around `settle` and the cash flows after it. */
export function couponSchedule(t: Treasury, settle: string): Schedule {
  if (t.kind === "bill") {
    return { previous: t.issueDate, flows: [{ date: t.maturityDate, amount: 100 }] };
  }
  if (daysBetween(settle, t.maturityDate) <= 0) {
    throw new Error(`${t.cusip} matures on ${t.maturityDate}, not after ${settle}`);
  }
  const eom = isMonthEnd(t.maturityDate);
  const dates: string[] = [];
  let k = 0;
  let d = t.maturityDate;
  while (daysBetween(settle, d) > 0) {
    dates.unshift(d);
    d = addMonths(t.maturityDate, -6 * ++k, eom);
  }
  const half = t.coupon / 2;
  return {
    previous: d,
    flows: dates.map((date, i) => ({
      date,
      amount: i === dates.length - 1 ? 100 + half : half,
    })),
  };
}

/** Accrued interest per 100 face at `settle` (0 for bills). */
export function accruedInterest(t: Treasury, settle: string): number {
  if (t.kind === "bill") return 0;
  const s = couponSchedule(t, settle);
  const period = daysBetween(s.previous, s.flows[0].date);
  return (t.coupon / 2) * (daysBetween(s.previous, settle) / period);
}

/** Dirty price per 100 at street-convention yield `y`. */
export function dirtyFromYield(t: Treasury, settle: string, y: number): number {
  const s = couponSchedule(t, settle);
  const next = s.flows[0].date;
  const w = daysBetween(settle, next) / daysBetween(s.previous, next);
  return s.flows.reduce((pv, cf, k) => pv + cf.amount / (1 + y / 2) ** (w + k), 0);
}

/** Treasury bill bond-equivalent yield from price and days to maturity. */
export function billYield(price: number, days: number): number {
  if (days <= 0) throw new Error("A bill must have days to maturity");
  if (days <= 182) return ((100 - price) / price) * (365 / days);
  const a = (2 * days) / 365 - 1;
  const b = days / 365;
  return (-2 * b + 2 * Math.sqrt(b * b - a * (1 - 100 / price))) / a;
}

/** Treasury bill bank discount rate (the auction quote): ACT/360 on face. */
export function billDiscountRate(price: number, days: number): number {
  return ((100 - price) / 100) * (360 / days);
}

/** Bisection: the x in [lo, hi] where f(x) = 0; f must change sign. */
export function solve(f: (x: number) => number, lo = -0.05, hi = 0.5): number {
  let flo = f(lo);
  if (flo * f(hi) > 0) throw new Error("solve: no sign change in the bracket");
  for (let i = 0; i < 200 && hi - lo > 1e-14; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (fm === 0) return mid;
    if (flo * fm < 0) hi = mid;
    else [lo, flo] = [mid, fm];
  }
  return (lo + hi) / 2;
}

/** Yield to maturity from a clean price: bills BEY, coupons street. */
export function yieldToMaturity(t: Treasury, settle: string, clean: number): number {
  if (t.kind === "bill") return billYield(clean, daysBetween(settle, t.maturityDate));
  const dirty = clean + accruedInterest(t, settle);
  return solve((y) => dirtyFromYield(t, settle, y) - dirty);
}
