/**
 * Yield to maturity from a clean price, by the street convention Treasury
 * and SIFMA use for notes, bonds and TIPS (the same maths Excel's YIELD
 * does with frequency 2, basis 1):
 *
 *   E = days in the coupon period, A = days from its start to settlement,
 *   DSC = E − A, w = DSC / E, n = coupons left, c = coupon per 100 a year
 *
 *   accrued = c/2 · A/E
 *   n = 1:  clean + accrued = (100 + c/2) / (1 + w · y/2)      (simple)
 *   n > 1:  clean + accrued = Σ_{k=1..n} (c/2)·v^(k−1+w) + 100·v^(n−1+w),
 *           v = 1 / (1 + y/2)
 *
 * For a TIPS, pass the real (unadjusted) clean price and the real coupon:
 * the result is the real yield. The index ratio scales price, accrued and
 * every cash flow alike, so it cancels out of the yield.
 *
 * Extend here: ex-coupon handling, odd first periods (a bond in its first,
 * long or short, coupon period), or a yield from a full (dirty) price.
 */
import { couponPeriod, daysBetween } from "./dates";

export interface BondTerms {
  /** Annual coupon, percent. */
  coupon: number;
  maturity: string;
}

/** Accrued interest per 100 face (real, for a TIPS) at `settle`. */
export function accruedInterest(bond: BondTerms, settle: string): number {
  const { prev, next } = couponPeriod(bond.maturity, settle);
  return ((bond.coupon / 2) * daysBetween(prev, settle)) / daysBetween(prev, next);
}

/** Dirty price per 100 at yield `y` (percent), by the convention above. */
export function dirtyPriceFromYield(bond: BondTerms, settle: string, y: number): number {
  const { prev, next, remaining: n } = couponPeriod(bond.maturity, settle);
  const w = daysBetween(settle, next) / daysBetween(prev, next);
  const c = bond.coupon / 2;
  const r = y / 100 / 2;
  if (n === 1) return (100 + c) / (1 + w * r);
  let pv = 0;
  for (let k = 1; k <= n; k++) pv += c / Math.pow(1 + r, k - 1 + w);
  return pv + 100 / Math.pow(1 + r, n - 1 + w);
}

export function cleanPriceFromYield(bond: BondTerms, settle: string, y: number): number {
  return dirtyPriceFromYield(bond, settle, y) - accruedInterest(bond, settle);
}

/**
 * The yield (percent) at which the clean price is `clean`. Bisection on
 * [−20%, 100%]: price falls as yield rises, so the root is unique; 200
 * halvings take the bracket far below 1e-12 bp.
 */
export function yieldFromCleanPrice(bond: BondTerms, settle: string, clean: number): number {
  if (!(clean > 0)) throw new Error(`Price must be positive, not ${clean}`);
  const target = clean + accruedInterest(bond, settle);
  let lo = -20;
  let hi = 100;
  const f = (y: number) => dirtyPriceFromYield(bond, settle, y) - target;
  if (f(lo) < 0 || f(hi) > 0) throw new Error(`No yield in [${lo}%, ${hi}%] for price ${clean}`);
  for (let i = 0; i < 200 && hi - lo > 1e-13; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
