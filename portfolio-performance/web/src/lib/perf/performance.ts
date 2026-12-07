// The starter logic: daily market value, time-weighted return (daily
// linking), money-weighted return (XIRR), period returns and the benchmark
// comparison. Plain functions over plain data (the closes and the
// portfolio), so the page, the server and the tests all run the same code.
//
// Conventions (also in the README):
// - Flows and trades happen at the close of their date. A day's return is
//   r_t = (MV_t - F_t) / MV_(t-1) - 1, where F_t is that day's external flow.
// - The calendar is the benchmark's trading days from inception.
// - Cash earns nothing. Closes are as recorded (see the README).
import type { Close, Flow, Portfolio } from "./types";

export interface DailyValue {
  date: string;
  /** Shares held after the day's trades. */
  holdings: Record<string, number>;
  cash: number;
  /** Cash plus every holding at the day's close. */
  marketValue: number;
  /** The day's external flow (deposit +, withdrawal -), 0 if none. */
  flow: number;
  /** The close used for each ticker (carried forward if the ticker had none that day). */
  prices: Record<string, number>;
}

const EPS = 1e-9;

/**
 * Day-by-day value of the portfolio from inception to `until` (default: the
 * last benchmark close). Throws if a flow or trade falls on a day with no
 * close, a sale takes more shares than held, or cash goes below zero.
 * Extend here: interest on cash, dividends as income, fees, intraday flows.
 */
export function dailyValues(p: Portfolio, closes: Record<string, Close[]>, until?: string): DailyValue[] {
  const bench = closes[p.benchmark];
  if (!bench?.length) throw new Error(`no closes for the benchmark ${p.benchmark}`);
  const dates = bench.map((c) => c.date).filter((d) => d >= p.inception && (!until || d <= until));
  if (dates[0] !== p.inception) throw new Error(`inception ${p.inception} is not a trading day with a ${p.benchmark} close`);
  const calendar = new Set(dates);
  for (const x of [...p.flows, ...p.trades]) {
    if (x.date <= dates[dates.length - 1] && !calendar.has(x.date)) throw new Error(`${x.date} is not a trading day`);
  }

  const series = new Map(p.tickers.map((t) => [t, new Map((closes[t] ?? []).map((c) => [c.date, c.close]))]));
  const last: Record<string, number> = {};
  const holdings: Record<string, number> = Object.fromEntries(p.tickers.map((t) => [t, 0]));
  let cash = 0;
  return dates.map((date) => {
    for (const t of p.tickers) {
      const c = series.get(t)!.get(date);
      if (c !== undefined) last[t] = c;
    }
    const flow = p.flows.filter((f) => f.date === date).reduce((a, f) => a + f.amount, 0);
    cash += flow;
    for (const tr of p.trades.filter((x) => x.date === date)) {
      const price = last[tr.ticker];
      if (price === undefined) throw new Error(`no ${tr.ticker} close on or before ${date}`);
      holdings[tr.ticker] += tr.quantity;
      if (holdings[tr.ticker] < -EPS) throw new Error(`${date}: sells more ${tr.ticker} than held`);
      cash -= tr.quantity * price;
    }
    if (cash < -0.005) throw new Error(`${date}: cash goes negative (${cash.toFixed(2)})`);
    let marketValue = cash;
    for (const t of p.tickers) {
      if (holdings[t] === 0) continue;
      if (last[t] === undefined) throw new Error(`no ${t} close on or before ${date}`);
      marketValue += holdings[t] * last[t];
    }
    return { date, holdings: { ...holdings }, cash, marketValue, flow, prices: { ...last } };
  });
}

/** r_t for each day after the first (index i holds day i's return; index 0 is 0). */
export function dailyReturns(values: DailyValue[]): number[] {
  return values.map((v, i) => (i === 0 ? 0 : (v.marketValue - v.flow) / values[i - 1].marketValue - 1));
}

/** Time-weighted return from the close of day `from` to the close of day `to` (indexes), by daily linking. */
export function twr(values: DailyValue[], from: number, to: number): number {
  const r = dailyReturns(values);
  let growth = 1;
  for (let i = from + 1; i <= to; i++) growth *= 1 + r[i];
  return growth - 1;
}

const DAY_MS = 86_400_000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

export interface CashFlow {
  date: string;
  /** From the investor's side: money put in is negative, money taken out (and the ending value) positive. */
  amount: number;
}

/**
 * The money-weighted return of dated cash flows: the rate r with
 * sum(amount_i / (1 + r)^(days_i / 365)) = 0, days counted from the first
 * flow (XIRR, ACT/365). Solved for the daily log rate by bisection, so it
 * never diverges; NaN when the flows have no sign change.
 * Returns the annualized rate and the return over the whole span.
 */
export function xirr(flows: CashFlow[]): { annualized: number; period: number; days: number } {
  const t0 = flows[0].date;
  const pts = flows.map((f) => ({ t: daysBetween(t0, f.date), a: f.amount }));
  const days = Math.max(...pts.map((p) => p.t));
  const npv = (d: number) => pts.reduce((s, p) => s + p.a * Math.exp(-d * p.t), 0);
  let lo = -0.05;
  let hi = 0.05; // per day: about -100% to +8e7% a year
  let flo = npv(lo);
  if (!(flo * npv(hi) < 0) || days === 0) return { annualized: NaN, period: NaN, days };
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (fm === 0) {
      lo = hi = mid;
      break;
    }
    if (fm * flo < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  const d = (lo + hi) / 2;
  return { annualized: Math.expm1(365 * d), period: Math.expm1(days * d), days };
}

/** Investor cash flows for the money-weighted return from day `from` to day `to`: start value in, flows, end value out. */
export function mwrFlows(values: DailyValue[], from: number, to: number): CashFlow[] {
  const cfs: CashFlow[] = [{ date: values[from].date, amount: -values[from].marketValue }];
  for (let i = from + 1; i <= to; i++) if (values[i].flow !== 0) cfs.push({ date: values[i].date, amount: -values[i].flow });
  cfs.push({ date: values[to].date, amount: values[to].marketValue });
  return cfs;
}

export type PeriodKind = "MTD" | "QTD" | "YTD" | "SI";
export const PERIODS: PeriodKind[] = ["MTD", "QTD", "YTD", "SI"];

/** First calendar day of the period containing `date`. */
export function periodStart(kind: Exclude<PeriodKind, "SI">, date: string): string {
  const [y, m] = date.split("-").map(Number);
  const month = kind === "MTD" ? m : kind === "QTD" ? Math.floor((m - 1) / 3) * 3 + 1 : 1;
  return `${y}-${String(month).padStart(2, "0")}-01`;
}

/**
 * The base day of a period ending at index `to`: the last trading day before
 * the period starts (returns run from its close). When the portfolio did
 * not exist then, the base is inception and `fromInception` is true.
 */
export function periodBase(values: DailyValue[], kind: PeriodKind, to: number): { from: number; fromInception: boolean } {
  if (kind === "SI") return { from: 0, fromInception: true };
  const start = periodStart(kind, values[to].date);
  let from = -1;
  for (let i = to; i >= 0; i--) {
    if (values[i].date < start) {
      from = i;
      break;
    }
  }
  return from < 0 ? { from: 0, fromInception: true } : { from, fromInception: false };
}

export interface PeriodRow {
  period: PeriodKind;
  from: string;
  to: string;
  fromInception: boolean;
  days: number;
  twr: number;
  benchmark: number;
  /** Portfolio TWR minus benchmark return (arithmetic). */
  excess: number;
  /** Money-weighted return over the period (not annualized). */
  mwr: number;
  /** Annualized TWR / benchmark / MWR, only for periods of a year or more. */
  annualized?: { twr: number; benchmark: number; mwr: number };
}

/** Benchmark close-to-close return between two dates (same calendar as the values). */
export function benchmarkReturn(bench: Close[], from: string, to: string): number {
  const at = (d: string) => {
    const c = bench.find((x) => x.date === d);
    if (!c) throw new Error(`no benchmark close on ${d}`);
    return c.close;
  };
  return at(to) / at(from) - 1;
}

const annualize = (r: number, days: number) => Math.pow(1 + r, 365 / days) - 1;

/** MTD, QTD, YTD and since inception, ending at index `to` (default: the last day). */
export function periodTable(values: DailyValue[], bench: Close[], to = values.length - 1): PeriodRow[] {
  return PERIODS.map((period) => {
    const { from, fromInception } = periodBase(values, period, to);
    const days = daysBetween(values[from].date, values[to].date);
    const t = twr(values, from, to);
    const b = from === to ? 0 : benchmarkReturn(bench, values[from].date, values[to].date);
    const m = from === to ? { period: 0, annualized: 0 } : xirr(mwrFlows(values, from, to));
    const row: PeriodRow = { period, from: values[from].date, to: values[to].date, fromInception, days, twr: t, benchmark: b, excess: t - b, mwr: m.period };
    if (days >= 365) row.annualized = { twr: annualize(t, days), benchmark: annualize(b, days), mwr: m.annualized };
    return row;
  });
}

export interface GrowthPoint {
  date: string;
  portfolio: number;
  benchmark: number;
}

/** Growth of `start` invested at inception: the portfolio by its TWR, the benchmark by its closes. */
export function growth(values: DailyValue[], bench: Close[], start = 10_000): GrowthPoint[] {
  const r = dailyReturns(values);
  const b = new Map(bench.map((c) => [c.date, c.close]));
  const b0 = b.get(values[0].date)!;
  let g = start;
  return values.map((v, i) => {
    if (i > 0) g *= 1 + r[i];
    return { date: v.date, portfolio: g, benchmark: (start * b.get(v.date)!) / b0 };
  });
}

/** Totals to the end day: net contributions and the gain they have earned. */
export function summary(values: DailyValue[], flows: Flow[], to = values.length - 1) {
  const end = values[to];
  const contributed = flows.filter((f) => f.date <= end.date).reduce((a, f) => a + f.amount, 0);
  return { date: end.date, marketValue: end.marketValue, cash: end.cash, netContributions: contributed, gain: end.marketValue - contributed };
}
