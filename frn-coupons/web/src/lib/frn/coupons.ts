/**
 * Treasury FRN interest, following the rules in 31 CFR Part 356,
 * Appendix B (as this starter reads them):
 *
 * 1. Index. The index rate is the high rate of the most recent 13-week
 *    bill auction, converted from a discount rate to a simple-interest
 *    money market yield on an actual/360 basis, rounded to 9 decimals:
 *
 *        index = 360·d / (360 − d·t)      d = high discount rate, t = 91 days
 *
 *    A new auction's rate applies from the calendar day after the auction.
 * 2. Lockout. For the two business days before each interest payment date
 *    the index is fixed at the rate in effect on the day before those two
 *    days start.
 * 3. Daily accrual. Each calendar day accrues (index + spread) / 360,
 *    rounded to 9 decimals, with index + spread floored at 0.
 * 4. Coupon. A quarter's interest per unit of face is the sum of its daily
 *    accruals; × face for an amount. Payment dates are the dated date's
 *    quarterly anniversaries (Jan 31, Apr 30, Jul 31, Oct 31 for these
 *    FRNs); an accrual period runs from one payment date (inclusive) to
 *    the next (exclusive), unadjusted for weekends.
 * 5. Projection. Days after the last known index use the current index
 *    held flat.
 *
 * Extend here: the actual bill term per auction (90/91/92 days; the
 * recorded series does not carry it, so t = 91 always), a reopening's
 * accrued interest at issue, price/discount margin, or a forward index
 * from a bill or SOFR curve instead of holding the index flat.
 */
import { addDays, addMonths, businessDaysBefore, daysBetween, isMonthEnd } from "./calendar";
import type { Fixing, Frn } from "./types";

/** The 13-week bill term this starter assumes for every auction. */
export const BILL_DAYS = 91;

export const round9 = (x: number) => Math.round(x * 1e9) / 1e9;

/** A bill discount rate (decimal) → simple money market yield (decimal),
 * rounded to 9 decimals. */
export function moneyMarketYield(discountRate: number, days = BILL_DAYS): number {
  return round9((360 * discountRate) / (360 - discountRate * days));
}

/** The auction that sets the index on `day`: the latest one strictly
 * before it. Fixings are oldest first. null if none. */
export function auctionFor(fixings: Fixing[], day: string): Fixing | null {
  let lo = 0;
  let hi = fixings.length - 1;
  let found: Fixing | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (fixings[mid].date < day) {
      found = fixings[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Interest payment dates, from the first after the dated date to
 * maturity, stepped back quarterly from maturity (month-end if maturity is
 * a month-end). */
export function paymentDates(frn: Frn): string[] {
  const eom = isMonthEnd(frn.maturityDate);
  const out: string[] = [];
  for (let k = 0; ; k++) {
    const d = addMonths(frn.maturityDate, -3 * k, eom);
    if (d <= frn.datedDate) break;
    out.push(d);
  }
  return out.reverse();
}

export interface Period {
  /** First day of accrual (the previous payment date, or the dated date). */
  start: string;
  /** Payment date; the last accrual day is the day before. */
  end: string;
}

export function periods(frn: Frn): Period[] {
  const pays = paymentDates(frn);
  return pays.map((end, i) => ({ start: i === 0 ? frn.datedDate : pays[i - 1], end }));
}

/** The first lockout day for a period ending on `paymentDate`: the second
 * business day before it. */
export const lockoutStart = (paymentDate: string) => businessDaysBefore(paymentDate, 2);

export interface DailyAccrual {
  date: string;
  /** The auction whose rate applies (for a lockout day, the one in effect
   * on the day before the lockout). */
  auction: Fixing;
  /** Money market yield of the auction's high rate, decimal. */
  index: number;
  /** max(0, index + spread). */
  rate: number;
  /** rate / 360, rounded to 9 decimals: interest per 1 of face. */
  accrual: number;
  lockout: boolean;
  /** True when the index is projected (held flat), not yet known. */
  projected: boolean;
}

export class MissingFixingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingFixingError";
  }
}

/**
 * Every day of `period` with its index and accrual. `knownThrough` is the
 * last day whose index is known; later days hold the latest known index
 * flat and are marked projected.
 */
export function dailyAccruals(
  frn: Frn,
  fixings: Fixing[],
  period: Period,
  knownThrough: string
): DailyAccrual[] {
  const lock = lockoutStart(period.end);
  const lockRef = addDays(lock, -1);
  const rows: DailyAccrual[] = [];
  for (let d = period.start; d < period.end; d = addDays(d, 1)) {
    const lockout = d >= lock;
    const ref = lockout ? lockRef : d;
    const projected = ref > knownThrough;
    const auction = auctionFor(fixings, projected ? addDays(knownThrough, 1) : ref);
    if (!auction) throw new MissingFixingError(`No 13-week bill auction before ${ref}`);
    const index = moneyMarketYield(auction.discountRate);
    const rate = Math.max(0, index + frn.spread);
    rows.push({ date: d, auction, index, rate, accrual: round9(rate / 360), lockout, projected });
  }
  return rows;
}

export interface Coupon extends Period {
  days: number;
  /** Sum of daily accruals: interest per 1 of face. */
  perUnit: number;
  /** Average annualised rate over the period: perUnit × 360 / days. */
  averageRate: number;
  /** Any day projected (only the current or a future period). */
  projected: boolean;
}

export function couponFrom(period: Period, rows: DailyAccrual[]): Coupon {
  const perUnit = rows.reduce((s, r) => s + r.accrual, 0);
  const days = daysBetween(period.start, period.end);
  return {
    ...period,
    days,
    perUnit,
    averageRate: (perUnit * 360) / days,
    projected: rows.some((r) => r.projected),
  };
}

export interface FrnView {
  frn: Frn;
  asOf: string;
  knownThrough: string;
  /** Periods paid on or before asOf, newest first (where fixings exist). */
  past: Coupon[];
  /** The period containing asOf; null after maturity or before dating. */
  current: (Coupon & { rows: DailyAccrual[]; accruedThroughAsOf: number }) | null;
  /** Past periods that could not be computed (no fixing that far back). */
  skipped: Period[];
}

/** Index known through the next weekly auction after the latest one: its
 * rate applies until (and including) the next auction day. */
export const defaultKnownThrough = (latestFixing: string) => addDays(latestFixing, 7);

/**
 * Past coupons, the current period's daily accruals and the projected
 * next coupon for one FRN, as of `asOf`.
 */
export function frnView(
  frn: Frn,
  fixings: Fixing[],
  asOf: string,
  knownThrough = fixings.length ? defaultKnownThrough(fixings[fixings.length - 1].date) : asOf
): FrnView {
  const past: Coupon[] = [];
  const skipped: Period[] = [];
  let current: FrnView["current"] = null;
  for (const p of periods(frn)) {
    if (p.end <= asOf) {
      try {
        past.push(couponFrom(p, dailyAccruals(frn, fixings, p, knownThrough)));
      } catch (e) {
        if (!(e instanceof MissingFixingError)) throw e;
        skipped.push(p);
      }
    } else if (p.start <= asOf) {
      const rows = dailyAccruals(frn, fixings, p, knownThrough);
      current = {
        ...couponFrom(p, rows),
        rows,
        accruedThroughAsOf: rows.filter((r) => r.date <= asOf).reduce((s, r) => s + r.accrual, 0),
      };
    }
  }
  return { frn, asOf, knownThrough, past: past.reverse(), current, skipped };
}
