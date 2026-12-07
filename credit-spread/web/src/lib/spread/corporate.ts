/**
 * Price → yield for a fixed-coupon corporate bond, the US corporate way.
 *
 * - Coupon schedule: semiannual, generated back from maturity in 6-month
 *   steps (CoreWeave 2030: 1 Jun / 1 Dec). Accrual starts no earlier than
 *   the dated date.
 * - Day count: 30/360 US (bond basis): a 31st becomes the 30th, and an end
 *   date on the 31st becomes the 30th when the start is the 30th or 31st.
 * - Accrued interest: coupon/2 × 30/360 days since the last coupon / 180.
 * - Yield: street convention, semiannual compounding with a fractional
 *   first period w = 30/360 days to the next coupon / 180:
 *     dirty = Σ CF_k / (1 + y/2)^(w + k).
 *   This reproduces valuation-service's YIELD_TO_MATURITY for this bond
 *   (16.4746021658 % at 81.375, settling 4 Dec 2026; see corporate.test.ts).
 *
 * Prices are per 100 face; rates are decimals (0.0925 = 9.25 %).
 *
 * Extend here: the February end-of-month rule of 30/360 US, yield to call /
 * yield to worst (the notes are callable at 104.625 from 1 Jun 2027 per the
 * corporate-bond page's call schedule; the ledger record says
 * callable = false, and spreads here are to maturity), odd long first coupons, T+1 settlement on the
 * SIFMA calendar.
 */
import { addMonths, daysBetween } from "../curve/dates";
import { solve } from "../curve/bond";
import type { CorporateBond } from "../curve/types";

export interface Flow {
  date: string;
  /** Per 100 face. */
  amount: number;
}

/** 30/360 US (bond basis) days from `a` to `b`. */
export function days360(a: string, b: string): number {
  const [y1, m1, d1raw] = a.split("-").map(Number);
  const [y2, m2, d2raw] = b.split("-").map(Number);
  const d1 = d1raw === 31 ? 30 : d1raw;
  const d2 = d2raw === 31 && d1 >= 30 ? 30 : d2raw;
  return 360 * (y2 - y1) + 30 * (m2 - m1) + (d2 - d1);
}

/** The last coupon date on or before `settle` and every payment after it. */
export function bondSchedule(bond: CorporateBond, settle: string): { previous: string; flows: Flow[] } {
  if (daysBetween(settle, bond.maturityDate) <= 0) {
    throw new Error(`${bond.isin} matures on ${bond.maturityDate}, not after ${settle}`);
  }
  const dates: string[] = [];
  let k = 0;
  let d = bond.maturityDate;
  while (daysBetween(settle, d) > 0) {
    dates.unshift(d);
    d = addMonths(bond.maturityDate, -6 * ++k);
  }
  const half = bond.coupon / 2;
  const previous = daysBetween(d, bond.datedDate) > 0 ? bond.datedDate : d;
  return {
    previous,
    flows: dates.map((date, i) => ({ date, amount: i === dates.length - 1 ? 100 + half : half })),
  };
}

/** Accrued interest per 100 face at `settle` (30/360). */
export function bondAccrued(bond: CorporateBond, settle: string): number {
  const { previous } = bondSchedule(bond, settle);
  return (bond.coupon / 2) * (days360(previous, settle) / 180);
}

/** Dirty price per 100 at street yield `y` (30/360 fractional period). */
export function bondDirtyFromYield(bond: CorporateBond, settle: string, y: number): number {
  const { flows } = bondSchedule(bond, settle);
  const w = days360(settle, flows[0].date) / 180;
  return flows.reduce((pv, cf, k) => pv + cf.amount / (1 + y / 2) ** (w + k), 0);
}

/** Yield to maturity from a clean price. */
export function bondYield(bond: CorporateBond, settle: string, clean: number): number {
  const dirty = clean + bondAccrued(bond, settle);
  return solve((y) => bondDirtyFromYield(bond, settle, y) - dirty, -0.05, 1);
}
