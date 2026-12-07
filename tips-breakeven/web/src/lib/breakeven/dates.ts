/**
 * Calendar helpers for semiannual Treasury coupons. Dates are ISO
 * "YYYY-MM-DD" strings; the arithmetic is on UTC days, so no time zone can
 * shift a date.
 *
 * Coupon dates follow Treasury's rule: they step back from maturity in
 * 6-month steps on the maturity's day of month. If maturity is the last day
 * of its month (e.g. 30 Apr, 28 Feb in a non-leap year), every coupon falls
 * on a month end (31 Oct, 31 Aug). Otherwise a day the month lacks is
 * clamped (none occur for the 15th-of-month notes and TIPS).
 *
 * Extend here: business-day adjustment for settlement dates (the page
 * settles on the price date, see README), or odd first coupons.
 */

const DAY_MS = 86_400_000;

export function toUtc(iso: string): number {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(ms) || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Not a date: ${iso}`);
  return ms;
}

export const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Actual days from a to b (negative if b is earlier). */
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);

export const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Whether `iso` is the last day of its month. */
export function isMonthEnd(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  return d === daysInMonth(y, m);
}

/** `iso` plus `months` (may be negative); month-end stays month-end when
 * `eom` is set, else the day is clamped to the target month's length. */
export function addMonths(iso: string, months: number, eom = false): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const last = daysInMonth(ty, tm);
  const day = eom ? last : Math.min(d, last);
  return `${ty}-${String(tm).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface CouponPeriod {
  /** Last coupon date on or before settlement (may precede the dated date). */
  prev: string;
  /** First coupon date after settlement. */
  next: string;
  /** Coupons still to be paid, including the one at maturity. */
  remaining: number;
}

/** The coupon period that contains `settle`, for a semiannual bond. */
export function couponPeriod(maturity: string, settle: string): CouponPeriod {
  if (daysBetween(settle, maturity) <= 0) {
    throw new Error(`Settlement ${settle} is not before maturity ${maturity}`);
  }
  const eom = isMonthEnd(maturity);
  let k = 0;
  let next = maturity;
  for (;;) {
    const prev = addMonths(maturity, -6 * (k + 1), eom);
    if (daysBetween(prev, settle) >= 0) return { prev, next, remaining: k + 1 };
    next = prev;
    k++;
  }
}

/** Years from a to b on an actual/365.25 basis, for chart axes and
 * interpolation weights only (not for pricing). */
export const yearsBetween = (a: string, b: string) => daysBetween(a, b) / 365.25;
