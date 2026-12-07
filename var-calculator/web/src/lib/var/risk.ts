/**
 * The VaR starter's core: plain functions, no I/O. The page calls
 * computeRisk; every step it uses is exported and tested on its own.
 *
 * Conventions (see the README for why):
 * - P&L is in dollars; VaR and ES are reported as positive losses.
 * - Returns are simple daily returns between consecutive common dates.
 * - Today's position values are applied to every historical return
 *   ("constant holdings" historical simulation).
 * - Historical VaR at confidence c over n days is the k-th worst P&L,
 *   k = ceil(n·(1 − c)); ES is the mean of those k worst.
 * - Parametric VaR = z·σ − μ and ES = σ·φ(z)/(1 − c) − μ, with μ, σ the
 *   mean and sample standard deviation of the portfolio P&L from the sample
 *   covariance matrix (σ² = vᵀΣv).
 * - h-day figures are the 1-day ones × √h (square-root-of-time).
 *
 * Extend here: log returns, exponentially weighted (EWMA) volatility,
 * filtered historical simulation, Monte Carlo, Cornish-Fisher, a Kupiec or
 * Christoffersen test on the backtest, or overlapping 10-day returns
 * instead of √10 scaling.
 */
import type { Close, Holding } from "./types";

export const CONFIDENCES = [0.95, 0.99] as const;

/** Closes on the dates every series shares, oldest first. */
export interface Aligned {
  dates: string[];
  /** ticker → close on each of `dates`. */
  prices: Record<string, number[]>;
}

/** Keeps only the dates every series has a close for. BTCUSD trades at
 * weekends; on common dates its Monday return spans the weekend. */
export function alignCloses(series: { ticker: string; closes: Close[] }[]): Aligned {
  if (!series.length) return { dates: [], prices: {} };
  const maps = series.map((s) => new Map(s.closes.map((c) => [c.date, c.close])));
  const dates = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
  const prices: Record<string, number[]> = {};
  series.forEach((s, i) => (prices[s.ticker] = dates.map((d) => maps[i].get(d)!)));
  return { dates, prices };
}

/** r_t = P_t / P_{t−1} − 1; one shorter than `prices`. */
export function simpleReturns(prices: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i++) out.push(prices[i] / prices[i - 1] - 1);
  return out;
}

export function mean(xs: number[]): number {
  if (!xs.length) return NaN;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Sample covariance (n − 1 denominator). */
export function covariance(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2 || ys.length !== n) return NaN;
  const mx = mean(xs);
  const my = mean(ys);
  let s = 0;
  for (let i = 0; i < n; i++) s += (xs[i] - mx) * (ys[i] - my);
  return s / (n - 1);
}

export function stdev(xs: number[]): number {
  return Math.sqrt(covariance(xs, xs));
}

export function covarianceMatrix(series: number[][]): number[][] {
  return series.map((a) => series.map((b) => covariance(a, b)));
}

/** Standard normal density. */
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Inverse standard normal CDF (Acklam's rational approximation, relative
 * error below 1.2e-9 over (0, 1)). */
export function normInv(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError(`normInv needs 0 < p < 1, got ${p}`);
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -normInv(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export interface Position {
  ticker: string;
  quantity: number;
  price: number;
  value: number;
  /** value / total value. */
  weight: number;
}

/** Each holding valued at the last aligned close. */
export function positions(holdings: Holding[], aligned: Aligned): Position[] {
  const last = aligned.dates.length - 1;
  const rows = holdings.map((h) => {
    const price = aligned.prices[h.ticker]?.[last] ?? NaN;
    return { ticker: h.ticker, quantity: h.quantity, price, value: h.quantity * price, weight: 0 };
  });
  const total = rows.reduce((s, r) => s + r.value, 0);
  for (const r of rows) r.weight = total ? r.value / total : 0;
  return rows;
}

/** Each asset's daily returns, and the portfolio P&L they give today's
 * values: pnl_t = Σ value_i · r_i,t. `dates[t]` is the day the return ends. */
export function portfolioPnl(
  aligned: Aligned,
  book: Position[]
): { dates: string[]; returns: number[][]; pnl: number[] } {
  const returns = book.map((p) => simpleReturns(aligned.prices[p.ticker] ?? []));
  const n = aligned.dates.length - 1;
  const pnl = Array.from({ length: Math.max(n, 0) }, (_, t) =>
    book.reduce((s, p, i) => s + p.value * returns[i][t], 0)
  );
  return { dates: aligned.dates.slice(1), returns, pnl };
}

/** How many worst days make the tail: ceil(n·(1 − c)), at least 1. The
 * epsilon keeps 750 × 0.05 = 37.5000000001 from rounding up to 39. */
export function tailCount(n: number, confidence: number): number {
  return Math.max(1, Math.ceil(n * (1 - confidence) - 1e-9));
}

export interface TailRisk {
  /** Positive loss. */
  var: number;
  es: number;
}

export interface HistoricalRisk extends TailRisk {
  /** Days in the tail (k) out of `n`. */
  tail: number;
  n: number;
}

/** Historical simulation: VaR = −(k-th worst P&L), ES = −mean(k worst). */
export function historicalRisk(pnl: number[], confidence: number): HistoricalRisk {
  if (!pnl.length) throw new Error("historicalRisk needs at least one P&L");
  const sorted = [...pnl].sort((a, b) => a - b);
  const k = tailCount(pnl.length, confidence);
  return { var: -sorted[k - 1], es: -mean(sorted.slice(0, k)), tail: k, n: pnl.length };
}

export interface ParametricRisk extends TailRisk {
  mu: number;
  sigma: number;
  z: number;
}

/** Variance-covariance VaR and ES for position values `values` over the
 * assets' return series `returns` (same order, same length). */
export function parametricRisk(values: number[], returns: number[][], confidence: number): ParametricRisk {
  const cov = covarianceMatrix(returns);
  let variance = 0;
  for (let i = 0; i < values.length; i++) {
    for (let j = 0; j < values.length; j++) variance += values[i] * values[j] * cov[i][j];
  }
  const sigma = Math.sqrt(variance);
  const mu = values.reduce((s, v, i) => s + v * mean(returns[i]), 0);
  const z = normInv(confidence);
  return { mu, sigma, z, var: z * sigma - mu, es: (sigma * normPdf(z)) / (1 - confidence) - mu };
}

/** Square-root-of-time: a 1-day figure scaled to `days`. */
export function scaleToHorizon(oneDay: number, days: number): number {
  return oneDay * Math.sqrt(days);
}

export interface Exception {
  date: string;
  pnl: number;
  var: number;
}

export interface Backtest {
  confidence: number;
  window: number;
  /** Days tested: each has a VaR from the `window` days before it. */
  tested: number;
  exceptions: Exception[];
  expected: number;
  /** Per tested day: the date, P&L and the VaR forecast for it. */
  path: Exception[];
}

/** Rolling historical VaR from the previous `window` days, compared with
 * each day's P&L; an exception is a loss bigger than that day's VaR. */
export function backtest(dates: string[], pnl: number[], confidence: number, window: number): Backtest {
  const path: Exception[] = [];
  for (let t = window; t < pnl.length; t++) {
    path.push({ date: dates[t], pnl: pnl[t], var: historicalRisk(pnl.slice(t - window, t), confidence).var });
  }
  const exceptions = path.filter((d) => d.pnl < -d.var);
  return { confidence, window, tested: path.length, exceptions, expected: path.length * (1 - confidence), path };
}

export type Zone = "green" | "yellow" | "red";

/** Basel traffic light for 99% VaR over 250 days: 0–4 green, 5–9 yellow,
 * 10 or more red. */
export function baselZone(exceptions: number): Zone {
  return exceptions <= 4 ? "green" : exceptions <= 9 ? "yellow" : "red";
}

export interface RiskInput {
  series: { ticker: string; closes: Close[] }[];
  holdings: Holding[];
  /** Most recent returns to use; 0 or more than available = all. */
  lookback: number;
  /** Rolling window for the backtest. */
  backtestWindow?: number;
  /** h for the scaled figures. */
  horizonDays?: number;
}

export interface RiskRow {
  confidence: number;
  historical: HistoricalRisk;
  parametric: ParametricRisk;
  /** The 1-day VaRs × √h. */
  scaled: { historical: number; parametric: number };
}

export interface RiskView {
  asOf: string;
  firstDate: string;
  book: Position[];
  total: number;
  pnlDates: string[];
  pnl: number[];
  rows: RiskRow[];
  horizonDays: number;
  backtests: Backtest[];
  /** 99% exceptions over the last 250 tested days, and their zone. */
  basel: { days: number; exceptions: number; zone: Zone } | null;
}

export function computeRisk(input: RiskInput): { ok: true; view: RiskView } | { ok: false; error: string } {
  const window = input.backtestWindow ?? 250;
  const horizonDays = input.horizonDays ?? 10;
  // A blank quantity input binds null: treat it, like 0, as no holding.
  const holdings = input.holdings.filter((h) => Number.isFinite(h.quantity) && h.quantity !== 0);
  if (!holdings.length) return { ok: false, error: "The portfolio has no holdings." };
  const used = input.series.filter((s) => holdings.some((h) => h.ticker === s.ticker));
  const missing = holdings.filter((h) => !used.some((s) => s.ticker === h.ticker && s.closes.length));
  if (missing.length) return { ok: false, error: `No closes for ${missing.map((m) => m.ticker).join(", ")}.` };
  const aligned = alignCloses(used);
  if (aligned.dates.length < 3) return { ok: false, error: "Too few common dates to compute returns." };

  const book = positions(holdings, aligned);
  const all = portfolioPnl(aligned, book);
  const n = input.lookback > 0 ? Math.min(input.lookback, all.pnl.length) : all.pnl.length;
  const pnl = all.pnl.slice(-n);
  const returns = all.returns.map((r) => r.slice(-n));
  const values = book.map((p) => p.value);

  const rows = CONFIDENCES.map((confidence): RiskRow => {
    const historical = historicalRisk(pnl, confidence);
    const parametric = parametricRisk(values, returns, confidence);
    return {
      confidence,
      historical,
      parametric,
      scaled: {
        historical: scaleToHorizon(historical.var, horizonDays),
        parametric: scaleToHorizon(parametric.var, horizonDays),
      },
    };
  });

  const backtests = CONFIDENCES.map((c) => backtest(all.dates, all.pnl, c, window));
  const bt99 = backtests[1];
  const last250 = bt99.path.slice(-250);
  const basel =
    last250.length === 250
      ? (() => {
          const exceptions = last250.filter((d) => d.pnl < -d.var).length;
          return { days: 250, exceptions, zone: baselZone(exceptions) };
        })()
      : null;

  return {
    ok: true,
    view: {
      asOf: aligned.dates[aligned.dates.length - 1],
      firstDate: all.dates[all.dates.length - n],
      book,
      total: values.reduce((a, b) => a + b, 0),
      pnlDates: all.dates.slice(-n),
      pnl,
      rows,
      horizonDays,
      backtests,
      basel,
    },
  };
}
