/**
 * QT runoff: plain functions, no gRPC and no SvelteKit, so the page can run
 * them in the browser too (the caps are editable there). The server load
 * (lib/server/holdings.ts) turns Position.Search and Security.Search
 * answers into `Holding`s; everything below is pure and tested on its own
 * (web/src/tests/runoff.test.ts).
 *
 * Each month of the horizon:
 * - maturing   = the face of the Treasuries maturing that month (after the
 *                as-of date), split into bills and coupons (notes, bonds,
 *                TIPS at par, FRNs);
 * - runoff     = min(maturing, cap). As the Fed's 2022 plan did, coupon
 *                securities count against the cap first, and bills make up
 *                any remainder;
 * - reinvested = maturing − runoff, rolled over at auction: `billsShare` of
 *                it into bills, the rest into coupons;
 * - holdings   = last month's − runoff (bills and coupons each move by what
 *                matured and what was reinvested into them).
 *
 * Simplifications (README): securities bought at auction are assumed not to
 * mature again within the horizon; TIPS are at par (no inflation
 * compensation); maturities are bucketed by their scheduled date.
 *
 * Extend here: roll reinvested bills at their own maturities, add the
 * MBS-into-bills reinvestment or reserve-management purchases, a cap that
 * steps down on a date.
 */

/** One Treasury position, as the load builds it. */
export interface Holding {
  cusip: string;
  productType: string;
  /** YYYY-MM-DD. */
  maturity: string;
  /** Face (par), DIRECTED_QUANTITY. */
  face: number;
  /** Percent, from Security.Search; null when not looked up. */
  couponRate: number | null;
}

export type Bucket = "bills" | "coupons";

export const BILL_TYPES = ["TBILL"];
export const COUPON_TYPES = ["TREASURY_NOTE", "TREASURY_BOND", "TIPS", "TREASURY_FRN"];

/** A product type's bucket, or null if it is not a Treasury (the cash row). */
export function bucketOf(productType: string): Bucket | null {
  if (BILL_TYPES.includes(productType)) return "bills";
  if (COUPON_TYPES.includes(productType)) return "coupons";
  return null;
}

export interface Split {
  bills: number;
  coupons: number;
}

export interface MaturityMonth extends Split {
  month: string;
  total: number;
  /** The securities maturing that month, earliest first. */
  securities: Holding[];
}

export interface RunoffRow {
  month: string;
  maturing: Split & { total: number };
  cap: number;
  runoff: Split & { total: number };
  reinvested: Split & { total: number };
  /** At the end of the month. */
  holdings: Split & { total: number };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The `count` months from `asOf`'s month on, as YYYY-MM. */
export function monthsFrom(asOf: string, count: number): string[] {
  const [y, m] = asOf.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const index = y * 12 + (m - 1) + i;
    return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
  });
}

/** Holdings on the as-of date: Treasuries maturing after it, by bucket. */
export function startingHoldings(holdings: Holding[], asOf: string): Split {
  const out: Split = { bills: 0, coupons: 0 };
  for (const h of holdings) {
    const b = bucketOf(h.productType);
    if (b && h.maturity > asOf) out[b] += h.face;
  }
  return out;
}

/** What matures in each of `months` (after `asOf`), by bucket. */
export function monthlyMaturities(holdings: Holding[], asOf: string, months: string[]): MaturityMonth[] {
  const by = new Map<string, MaturityMonth>(
    months.map((month) => [month, { month, bills: 0, coupons: 0, total: 0, securities: [] }])
  );
  for (const h of holdings) {
    const b = bucketOf(h.productType);
    const m = by.get(h.maturity.slice(0, 7));
    if (!b || !m || h.maturity <= asOf) continue;
    m[b] += h.face;
    m.total += h.face;
    m.securities.push(h);
  }
  for (const m of by.values()) {
    m.securities.sort((a, b) => a.maturity.localeCompare(b.maturity) || b.face - a.face);
  }
  return months.map((month) => by.get(month)!);
}

/** One cap per month: `perMonth`, with any per-month overrides. A cap is a
 * dollar amount ≥ 0; Infinity means no cap (everything runs off). */
export function capsFor(months: string[], perMonth: number, overrides: Record<string, number> = {}): number[] {
  return months.map((m) => {
    const cap = overrides[m] ?? perMonth;
    if (!(cap >= 0)) throw new Error(`cap for ${m} must be a number ≥ 0, got ${cap}`);
    return cap;
  });
}

/** The runoff month by month (see the module comment). */
export function projectRunoff(
  start: Split,
  maturities: MaturityMonth[],
  caps: number[],
  billsShare: number
): RunoffRow[] {
  if (caps.length !== maturities.length) throw new Error("one cap per month is needed");
  if (!(billsShare >= 0 && billsShare <= 1)) throw new Error(`bills share must be between 0 and 1, got ${billsShare}`);
  let bills = start.bills;
  let coupons = start.coupons;
  return maturities.map((m, i) => {
    const cap = caps[i];
    const runoffCoupons = Math.min(m.coupons, cap);
    const runoffBills = Math.min(m.bills, cap - runoffCoupons);
    const reinvested = m.total - runoffCoupons - runoffBills;
    const reinvestBills = reinvested * billsShare;
    const reinvestCoupons = reinvested - reinvestBills;
    bills += reinvestBills - m.bills;
    coupons += reinvestCoupons - m.coupons;
    return {
      month: m.month,
      maturing: { bills: m.bills, coupons: m.coupons, total: m.total },
      cap,
      runoff: { bills: runoffBills, coupons: runoffCoupons, total: runoffBills + runoffCoupons },
      reinvested: { bills: reinvestBills, coupons: reinvestCoupons, total: reinvested },
      holdings: { bills, coupons, total: bills + coupons },
    };
  });
}

/** The path's headline figures. */
export function summary(start: Split, rows: RunoffRow[]) {
  const end = rows.length ? rows[rows.length - 1].holdings : { ...start, total: start.bills + start.coupons };
  const sum = (f: (r: RunoffRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  return {
    start: start.bills + start.coupons,
    end: end.total,
    maturing: sum((r) => r.maturing.total),
    runoff: sum((r) => r.runoff.total),
    reinvested: sum((r) => r.reinvested.total),
    /** Months where the cap was reached (maturing > cap). */
    capBinding: rows.filter((r) => r.maturing.total > r.cap).length,
  };
}
