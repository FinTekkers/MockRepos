/**
 * The cash-flow ladder: plain functions, no gRPC and no SvelteKit. The
 * server load (lib/server/holdings.ts) turns Position.Search and
 * Security.Search answers into `Holding`s; everything below is pure and
 * tested on its own (web/src/tests/cashflows.test.ts).
 *
 * Rules (README: The starter logic):
 * - T-bills: principal (face) on the maturity date.
 * - Notes and bonds: a coupon of face × rate / frequency on every
 *   scheduled date after the as-of date, and the principal at maturity.
 *   Coupon dates step back from the maturity date in 12 / frequency month
 *   steps; a maturity on the last day of a month puts every coupon on the
 *   last day of its month (Treasury's end-of-month rule). A first coupon
 *   period that starts before the dated date is prorated by actual days.
 * - TIPS: projected on the indexed principal on the as-of date (face +
 *   INFLATION_COMPENSATION), held flat: zero inflation from here on.
 *   Coupons are real rate / frequency × indexed principal; the principal
 *   paid is max(face, indexed principal) (the deflation floor).
 * - FRNs: the principal at maturity is included; the floating interest is
 *   not projected, and each FRN is listed in `excluded`.
 * - Anything else (the cash row, a security with no terms) is excluded and
 *   listed with the reason.
 * - Payments are bucketed by their scheduled date, not rolled for weekends
 *   or holidays.
 *
 * Extend here: business-day rolls, an inflation path for TIPS, FRN interest
 * from the 13-week bill fixings, other portfolios.
 */

/** One position with its security's terms, as the load builds it. */
export interface Holding {
  securityId: string;
  cusip: string;
  productType: string;
  /** YYYY-MM-DD; "" when the position has none (the cash row). */
  maturity: string;
  /** Face (par), DIRECTED_QUANTITY. */
  face: number;
  /** TIPS only: INFLATION_COMPENSATION on the as-of date; 0 otherwise. */
  inflationCompensation: number;
  /** The security's terms (Security.Search), or null if none came back. */
  terms: {
    /** Percent, e.g. 4.25. 0 for bills. */
    couponRate: number;
    /** Coupons a year (2 for Treasuries); 0 for bills. */
    couponFrequency: number;
    /** YYYY-MM-DD; interest accrues from here. */
    datedDate: string;
  } | null;
}

export type FlowKind = "COUPON" | "PRINCIPAL";

export interface CashFlow {
  /** Scheduled payment date, YYYY-MM-DD. */
  date: string;
  /** YYYY-MM. */
  month: string;
  cusip: string;
  productType: string;
  kind: FlowKind;
  amount: number;
}

export interface Exclusion {
  cusip: string;
  productType: string;
  maturity: string;
  face: number;
  /** What was left out. */
  reason: string;
  /** True if the principal is still in the ladder (FRNs). */
  principalIncluded: boolean;
}

export interface LadderRow {
  month: string;
  coupon: number;
  principal: number;
  total: number;
  /** Running total of `total` from the first month. */
  cumulative: number;
  /** How many cash flows fall in the month. */
  flows: number;
}

// ------------------------------------------------------------------ dates

const pad = (n: number) => String(n).padStart(2, "0");

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  return [y, m, d];
}

export function isMonthEnd(iso: string): boolean {
  const [y, m, d] = parts(iso);
  return d === daysInMonth(y, m);
}

/** `iso` moved by `months` (may be negative). With `eom`, the result is the
 * last day of its month; otherwise the day is kept, clamped to the month. */
export function addMonths(iso: string, months: number, eom = false): string {
  const [y, m, d] = parts(iso);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = daysInMonth(year, month);
  return `${year}-${pad(month)}-${pad(eom ? last : Math.min(d, last))}`;
}

const dayNumber = (iso: string) => Date.UTC(...(([y, m, d]) => [y, m - 1, d] as const)(parts(iso))) / 864e5;

/** Actual days from `a` to `b`. */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

export const monthOf = (iso: string) => iso.slice(0, 7);

/** The `count` months from `asOf`'s month on, as YYYY-MM. */
export function monthsFrom(asOf: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => monthOf(addMonths(`${monthOf(asOf)}-01`, i)));
}

/**
 * A coupon schedule: every scheduled coupon date after `after`, up to and
 * including `maturity`, ascending, each with the start of its period.
 * Dates step back from the maturity date by 12 / `frequency` months.
 */
export function couponSchedule(
  maturity: string,
  frequency: number,
  after: string
): { date: string; periodStart: string }[] {
  if (!(frequency > 0) || 12 % frequency !== 0) throw new Error(`unsupported coupon frequency ${frequency}`);
  const step = 12 / frequency;
  const eom = isMonthEnd(maturity);
  const out: { date: string; periodStart: string }[] = [];
  for (let k = 0; ; k++) {
    const date = addMonths(maturity, -k * step, eom);
    if (date <= after) break;
    out.push({ date, periodStart: addMonths(maturity, -(k + 1) * step, eom) });
  }
  return out.reverse();
}

// ------------------------------------------------------------- projection

export const BILL_TYPES = ["TBILL"];
export const FIXED_COUPON_TYPES = ["TREASURY_NOTE", "TREASURY_BOND"];
export const TIPS_TYPES = ["TIPS"];
export const FRN_TYPES = ["TREASURY_FRN"];

/** One holding's cash flows after `asOf`, up to and including `until`
 * (both YYYY-MM-DD), or why it was (partly) excluded. */
export function projectHolding(
  h: Holding,
  asOf: string,
  until: string
): { flows: CashFlow[]; excluded?: Exclusion } {
  const flow = (date: string, kind: FlowKind, amount: number): CashFlow => ({
    date,
    month: monthOf(date),
    cusip: h.cusip,
    productType: h.productType,
    kind,
    amount,
  });
  const exclusion = (reason: string, principalIncluded = false): Exclusion => ({
    cusip: h.cusip,
    productType: h.productType,
    maturity: h.maturity,
    face: h.face,
    reason,
    principalIncluded,
  });
  const inWindow = (date: string) => date > asOf && date <= until;
  const principal = (amount: number) => (inWindow(h.maturity) ? [flow(h.maturity, "PRINCIPAL", amount)] : []);

  if (!h.maturity) return { flows: [], excluded: exclusion("no maturity date (not a security)") };
  if (h.maturity <= asOf) return { flows: [], excluded: exclusion("matured on or before the as-of date") };
  if (BILL_TYPES.includes(h.productType)) return { flows: principal(h.face) };
  if (FRN_TYPES.includes(h.productType)) {
    return {
      flows: principal(h.face),
      excluded: exclusion("floating-rate interest not projected; principal included", true),
    };
  }
  const isTips = TIPS_TYPES.includes(h.productType);
  if (!isTips && !FIXED_COUPON_TYPES.includes(h.productType)) {
    return { flows: [], excluded: exclusion(`product type ${h.productType || "unknown"} not projected`) };
  }
  if (!h.terms) return { flows: [], excluded: exclusion("no security terms (Security.Search returned none)") };
  if (!(h.terms.couponFrequency > 0)) return { flows: [], excluded: exclusion("no coupon frequency in the terms") };

  // TIPS: today's indexed principal, held flat (zero inflation from here on).
  const base = isTips ? h.face + h.inflationCompensation : h.face;
  const regular = (base * h.terms.couponRate) / 100 / h.terms.couponFrequency;
  const flows: CashFlow[] = [];
  for (const { date, periodStart } of couponSchedule(h.maturity, h.terms.couponFrequency, asOf)) {
    if (date > until) break;
    let amount = regular;
    // A first period that starts before the dated date: actual days only.
    if (h.terms.datedDate && periodStart < h.terms.datedDate) {
      if (date <= h.terms.datedDate) continue;
      amount = (regular * daysBetween(h.terms.datedDate, date)) / daysBetween(periodStart, date);
    }
    flows.push(flow(date, "COUPON", amount));
  }
  flows.push(...principal(isTips ? Math.max(h.face, base) : h.face));
  return { flows };
}

/** The window: payments after `asOf` in the `months` calendar months from
 * `asOf`'s month (default 120: ten years). */
export function windowOf(asOf: string, months = 120): { from: string; until: string; months: string[] } {
  const list = monthsFrom(asOf, months);
  const last = list[list.length - 1];
  const [y, m] = last.split("-").map(Number);
  return { from: asOf, until: `${last}-${pad(daysInMonth(y, m))}`, months: list };
}

/** Every holding's flows in the window, by date (then CUSIP, coupon first). */
export function projectPortfolio(holdings: Holding[], asOf: string, months = 120) {
  const window = windowOf(asOf, months);
  const flows: CashFlow[] = [];
  const excluded: Exclusion[] = [];
  for (const h of holdings) {
    const r = projectHolding(h, asOf, window.until);
    flows.push(...r.flows);
    if (r.excluded) excluded.push(r.excluded);
  }
  flows.sort((a, b) => a.date.localeCompare(b.date) || a.cusip.localeCompare(b.cusip) || a.kind.localeCompare(b.kind));
  excluded.sort((a, b) => a.productType.localeCompare(b.productType) || a.maturity.localeCompare(b.maturity));
  return { window, flows, excluded };
}

/** One row per month of `months` (every month, even an empty one). */
export function monthlyLadder(flows: CashFlow[], months: string[]): LadderRow[] {
  const by = new Map(months.map((m) => [m, { coupon: 0, principal: 0, flows: 0 }]));
  for (const f of flows) {
    const b = by.get(f.month);
    if (!b) throw new Error(`cash flow on ${f.date} is outside the ladder's months`);
    if (f.kind === "COUPON") b.coupon += f.amount;
    else b.principal += f.amount;
    b.flows++;
  }
  let cumulative = 0;
  return months.map((month) => {
    const b = by.get(month)!;
    const total = b.coupon + b.principal;
    cumulative += total;
    return { month, coupon: b.coupon, principal: b.principal, total, cumulative, flows: b.flows };
  });
}

/** The `n` months with the largest total, largest first (earlier month on a tie). */
export function largestMonths(rows: LadderRow[], n = 5): LadderRow[] {
  return [...rows].sort((a, b) => b.total - a.total || a.month.localeCompare(b.month)).slice(0, n);
}

export function totals(rows: LadderRow[]) {
  const coupon = rows.reduce((s, r) => s + r.coupon, 0);
  const principal = rows.reduce((s, r) => s + r.principal, 0);
  return { coupon, principal, total: coupon + principal };
}

/** One month's flows, largest first. */
export function flowsInMonth(flows: CashFlow[], month: string): CashFlow[] {
  return flows
    .filter((f) => f.month === month)
    .sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date) || a.cusip.localeCompare(b.cusip));
}
