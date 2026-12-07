/**
 * The CPI calculator's starter logic, plain functions over monthly CPI-U
 * NSA index levels (1982–84 = 100):
 *
 *   value in month B dollars = amount × CPI(B) / CPI(A)
 *   cumulative inflation     = CPI(B) / CPI(A) − 1
 *   annualised inflation     = (CPI(B) / CPI(A))^(12 / months) − 1
 *   12-month (YoY) change    = CPI(m) / CPI(m − 12) − 1
 *   1-month change           = CPI(m) / CPI(m − 1) − 1
 *
 * BLS publishes percent changes rounded to one decimal, computed from the
 * unrounded (3-decimal) index levels; blsPct does the same rounding.
 *
 * A month with no reading (October 2025: BLS never published it, after the
 * 2025 federal shutdown) is a gap: any figure that needs it is null with a
 * reason, never filled in. Treasury's 325.604 for TIPS (see MockRepos tips/)
 * is a TIPS accrual substitute, not a BLS index, so it is not used here.
 *
 * Extend here: annual averages (BLS's yearly CPI), seasonally adjusted
 * changes (CUSR0000SA0 is on the same service), or chained C-CPI-U.
 */
import type { Close, CpiMonth } from "./types";

/** "YYYY-MM" plus `n` months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Whole months from a to b ("YYYY-MM"), negative if b is earlier. */
export function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** One entry per month from monthly closes (stamped on the 1st), oldest
 * first; a later duplicate for the same month replaces an earlier one. */
export function monthsFromCloses(closes: Close[]): CpiMonth[] {
  const byMonth = new Map<string, number>();
  for (const c of closes) byMonth.set(c.date.slice(0, 7), c.close);
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, index]) => ({ month, index }));
}

/** Months between the first and last reading that have none. */
export function missingMonths(months: CpiMonth[]): string[] {
  if (!months.length) return [];
  const have = new Set(months.map((m) => m.month));
  const out: string[] = [];
  const last = months[months.length - 1].month;
  for (let m = months[0].month; m <= last; m = addMonths(m, 1)) if (!have.has(m)) out.push(m);
  return out;
}

export type Series = Map<string, number>;
export const toSeries = (months: CpiMonth[]): Series => new Map(months.map((m) => [m.month, m.index]));

/** Round half away from zero to `dp` decimals on the decimal value. */
export function roundTo(x: number, dp: number): number {
  const a = Math.abs(Number(x.toPrecision(15)));
  return Math.sign(x) * Number(`${Math.round(Number(`${a}e${dp}`))}e-${dp}`);
}

/** A fraction (0.0291) as BLS prints it: percent to one decimal (2.9). */
export const blsPct = (fraction: number) => roundTo(fraction * 100, 1);

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface Conversion {
  amount: number;
  from: string;
  to: string;
  fromIndex: number;
  toIndex: number;
  /** amount in `to`-month dollars. */
  value: number;
  /** CPI(to) / CPI(from) − 1, a fraction. */
  cumulative: number;
  months: number;
  /** Compound annual rate, a fraction; null when from = to. */
  annualised: number | null;
}

function level(series: Series, month: string): Result<{ index: number }> {
  if (!isMonth(month)) return { ok: false, error: `Not a month: ${month}` };
  const index = series.get(month);
  if (index === undefined) return { ok: false, error: `No CPI-U reading for ${month}` };
  return { ok: true, index };
}

/** What `amount` dollars in month `from` are worth in month `to` dollars. */
export function convert(series: Series, amount: number, from: string, to: string): Result<Conversion> {
  if (!Number.isFinite(amount)) return { ok: false, error: "Enter an amount" };
  const a = level(series, from);
  if (!a.ok) return a;
  const b = level(series, to);
  if (!b.ok) return b;
  const ratio = b.index / a.index;
  const months = monthsBetween(from, to);
  return {
    ok: true,
    amount,
    from,
    to,
    fromIndex: a.index,
    toIndex: b.index,
    value: amount * ratio,
    cumulative: ratio - 1,
    months,
    annualised: months === 0 ? null : Math.pow(ratio, 12 / months) - 1,
  };
}

/** CPI(m) / CPI(m − lag) − 1, or null when either month is missing. */
export function change(series: Series, month: string, lag: number): number | null {
  const now = series.get(month);
  const then = series.get(addMonths(month, -lag));
  return now === undefined || then === undefined ? null : now / then - 1;
}

export interface YoyRow {
  month: string;
  index: number;
  /** 12-month change, a fraction; null if the year-ago month is missing. */
  yoy: number | null;
  /** 1-month change, a fraction; null if last month is missing. */
  mom: number | null;
}

/** One row per recorded month in [from, to] (inclusive), newest first. */
export function yoyTable(months: CpiMonth[], from?: string, to?: string): YoyRow[] {
  const series = toSeries(months);
  return months
    .filter((m) => (!from || m.month >= from) && (!to || m.month <= to))
    .map((m) => ({
      month: m.month,
      index: m.index,
      yoy: change(series, m.month, 12),
      mom: change(series, m.month, 1),
    }))
    .reverse();
}
