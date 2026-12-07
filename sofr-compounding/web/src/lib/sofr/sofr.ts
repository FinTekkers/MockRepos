/**
 * SOFR compounded in arrears, the SOFR Averages and a SOFR Index, after
 * the New York Fed's published methodology:
 *
 *   rate = [ Π (1 + SOFRᵢ · nᵢ / 360) − 1 ] · 360 / d
 *
 * where i runs over the business days of the period (plus its start date
 * if that is not a business day), SOFRᵢ is the fixing for that business
 * day (a non-business day takes the preceding business day's fixing), nᵢ
 * is the calendar days it applies for (to the next business day or the
 * period end, so a Friday rate counts three times over a weekend), and d
 * is the calendar days in the period.
 *
 * Business days are the days with a fixing: the recorded series is the
 * calendar (US Government securities business days, as SIFMA sets them).
 *
 * Conventions for an interest period [start, end):
 * - "plain": no lag; the fixing for each day of the period.
 * - "lookback" (lag p, no observation shift): each business day of the
 *   interest period, weighted by its own calendar days, takes the fixing
 *   p business days earlier.
 * - "shift" (observation shift p): the whole observation period moves p
 *   business days back, [start − p, end − p); fixings and weights both
 *   come from it, and d is its length.
 * Interest = notional · rate · D / 360, with D the interest period's days.
 *
 * SOFR Averages (30, 90, 180 days) published on date T compound "plain"
 * over the calendar window [T − N, T). The SOFR Index here is rebased to
 * 1 on the first recorded fixing (the published index started at 1.0 on
 * 2 Apr 2018; ratios between dates are the same either way).
 *
 * Extend here: a lockout (rate cut-off), payment delay, a floor, rounding
 * conventions of a particular loan or FRN document, the published index
 * level (record from 2 Apr 2018), or a holiday calendar for future dates.
 */
import type { Close } from "./types";

export type Method = "plain" | "lookback" | "shift";

export interface Convention {
  method: Method;
  /** Business days of lag (ignored for "plain"). */
  lag: number;
}

/** The fixings as a calendar: business days in order, rates as decimals. */
export interface Series {
  dates: string[];
  rates: number[];
  /** date → position in `dates`. */
  index: Map<string, number>;
}

export interface DailyRow {
  /** The day the rate applies from (a business day, or the period start). */
  date: string;
  /** The business day whose fixing is used. */
  rateDate: string;
  rate: number;
  /** Calendar days the rate applies for. */
  days: number;
  /** Π (1 + rate · days / 360) up to and including this row. */
  cumulative: number;
}

export interface Compounded {
  ok: true;
  start: string;
  end: string;
  /** The window the fixings were observed over (differs for "shift"). */
  observationStart: string;
  observationEnd: string;
  rows: DailyRow[];
  /** Days in the interest period (D) and in the compounding window (d). */
  interestDays: number;
  compoundingDays: number;
  /** Annualised compounded rate, decimal, ACT/360. */
  rate: number;
}

export type Result = Compounded | { ok: false; error: string };

const DAY_MS = 86_400_000;
const ms = (iso: string) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(t)) throw new Error(`Not a date: ${iso}`);
  return t;
};
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY_MS);
export const addDays = (iso: string, n: number) =>
  new Date(ms(iso) + n * DAY_MS).toISOString().slice(0, 10);

/** Closes (percent) → a Series (decimals), sorted, one fixing per date. */
export function toSeries(closes: readonly Close[]): Series {
  const byDate = new Map<string, number>();
  for (const c of closes) if (Number.isFinite(c.close)) byDate.set(c.date, c.close / 100);
  const dates = [...byDate.keys()].sort();
  return { dates, rates: dates.map((d) => byDate.get(d)!), index: new Map(dates.map((d, i) => [d, i])) };
}

export const isBusinessDay = (s: Series, date: string) => s.index.has(date);

/** Position of the last business day on or before `date`, or −1. */
export function onOrBefore(s: Series, date: string): number {
  let lo = 0;
  let hi = s.dates.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.dates[mid] <= date) [found, lo] = [mid, mid + 1];
    else hi = mid - 1;
  }
  return found;
}

/** The business day `lag` business days before `date`'s own (on or before). */
export function lagDate(s: Series, date: string, lag: number): string | undefined {
  const i = onOrBefore(s, date);
  return i - lag >= 0 && i >= 0 ? s.dates[i - lag] : undefined;
}

/** The segments of [start, end): the start, then every business day after it. */
function segments(s: Series, start: string, end: string): { date: string; days: number }[] {
  const starts = [start];
  for (let i = onOrBefore(s, start) + 1; i < s.dates.length && s.dates[i] < end; i++) {
    if (s.dates[i] > start) starts.push(s.dates[i]);
  }
  return starts.map((date, k) => ({ date, days: daysBetween(date, starts[k + 1] ?? end) }));
}

/**
 * The latest end date the data can cover: the weekday after the last
 * fixing. Beyond it the business days (and fixings) are unknown.
 */
export function lastUsableEnd(s: Series): string {
  let d = addDays(s.dates[s.dates.length - 1], 1);
  while ([0, 6].includes(new Date(ms(d)).getUTCDay())) d = addDays(d, 1);
  return d;
}

/** Compounds rows built from (date, days, rateDate) triples. */
function compoundRows(
  s: Series,
  parts: { date: string; days: number; rateDate: string | undefined }[]
): DailyRow[] | string {
  let cumulative = 1;
  const rows: DailyRow[] = [];
  for (const p of parts) {
    const i = p.rateDate === undefined ? undefined : s.index.get(p.rateDate);
    if (i === undefined) return `No SOFR fixing for ${p.date} (needs ${p.rateDate ?? "a business day before the data starts"})`;
    cumulative *= 1 + (s.rates[i] * p.days) / 360;
    rows.push({ date: p.date, rateDate: p.rateDate!, rate: s.rates[i], days: p.days, cumulative });
  }
  return rows;
}

/** SOFR compounded in arrears over [start, end) under `convention`. */
export function compound(s: Series, start: string, end: string, convention: Convention): Result {
  const interestDays = daysBetween(start, end);
  if (interestDays <= 0) return { ok: false, error: "The period must end after it starts" };
  if (!s.dates.length) return { ok: false, error: "No SOFR fixings" };
  const lag = convention.method === "plain" ? 0 : Math.max(0, Math.floor(convention.lag));

  let observationStart = start;
  let observationEnd = end;
  let parts: { date: string; days: number; rateDate: string | undefined }[];
  if (convention.method === "shift") {
    const os = lagDate(s, start, lag);
    const oe = lagDate(s, end, lag);
    if (!os || !oe) return { ok: false, error: `The shifted period starts before the first fixing (${s.dates[0]})` };
    observationStart = os;
    observationEnd = oe;
    if (daysBetween(os, oe) <= 0) return { ok: false, error: "The shifted observation period is empty" };
    parts = segments(s, os, oe).map((g) => ({ ...g, rateDate: lagDate(s, g.date, 0) }));
  } else {
    parts = segments(s, start, end).map((g) => ({ ...g, rateDate: lagDate(s, g.date, lag) }));
  }
  const usable = lastUsableEnd(s);
  if (observationEnd > usable) {
    return { ok: false, error: `The period runs past the recorded fixings: it can end on ${usable} at the latest` };
  }
  const rows = compoundRows(s, parts);
  if (typeof rows === "string") return { ok: false, error: rows };
  const compoundingDays = convention.method === "shift" ? daysBetween(observationStart, observationEnd) : interestDays;
  const product = rows[rows.length - 1].cumulative;
  return {
    ok: true,
    start,
    end,
    observationStart,
    observationEnd,
    rows,
    interestDays,
    compoundingDays,
    rate: ((product - 1) * 360) / compoundingDays,
  };
}

/** Interest on `notional` for a compounded result: N · rate · D / 360. */
export const interest = (notional: number, r: Compounded) => (notional * r.rate * r.interestDays) / 360;

/** Rounds a decimal rate to `dp` decimals of a percent (NY Fed: 5). */
export const roundPct = (rate: number, dp = 5) => Math.round(rate * 100 * 10 ** dp) / 10 ** dp;

export const AVERAGE_WINDOWS = [30, 90, 180] as const;

/** The N-day SOFR Average as published on `date`: plain over [date − N, date). */
export function sofrAverage(s: Series, date: string, days: number): Result {
  return compound(s, addDays(date, -days), date, { method: "plain", lag: 0 });
}

export interface IndexPoint {
  date: string;
  index: number;
}

/**
 * SOFR Index on every business day, rebased to 1 on the first fixing:
 * index(next) = index(day) · (1 + SOFR(day) · n / 360).
 */
export function sofrIndex(s: Series): IndexPoint[] {
  const out: IndexPoint[] = [];
  let index = 1;
  s.dates.forEach((date, i) => {
    if (i > 0) index *= 1 + (s.rates[i - 1] * daysBetween(s.dates[i - 1], date)) / 360;
    out.push({ date, index });
  });
  return out;
}

/** The compounded rate between two index values `days` apart. */
export const rateFromIndex = (startIndex: number, endIndex: number, days: number) =>
  ((endIndex / startIndex - 1) * 360) / days;
