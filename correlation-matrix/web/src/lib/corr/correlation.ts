/**
 * The correlation starter's core: plain functions, no I/O. The page calls
 * correlationMatrix and rollingCorrelation; each step is exported and
 * tested on its own.
 *
 * Conventions (see the README):
 * - Series are aligned on the dates they all share; returns are daily log
 *   returns ln(P_t / P_{t−1}) between consecutive common dates, so BTCUSD's
 *   weekend move lands on Monday, as for the equities.
 * - The matrix uses one common set of dates for every pair (listwise), so
 *   it is a proper correlation matrix. Adding a short series (AAPL, NVDA
 *   from 13 Oct 2025) therefore shortens the window for every pair.
 * - Pearson correlation; a flat series has no correlation (NaN).
 *
 * Extend here: pairwise-complete matrices, Spearman or Kendall rank
 * correlation, exponentially weighted correlation, a Fisher-z confidence
 * interval per cell, hierarchical clustering to order the heatmap, or
 * weekly returns to soften the asynchronous BTC/equity close.
 */
import type { Close } from "./types";

/** Returns per window choice; 0 = every common return. */
export const WINDOWS = [
  { label: "3M", days: 63 },
  { label: "6M", days: 126 },
  { label: "1Y", days: 252 },
  { label: "2Y", days: 504 },
  { label: "All", days: 0 },
] as const;

export const ROLLING_WINDOW = 60;

export interface Aligned {
  dates: string[];
  /** ticker → close on each of `dates`. */
  prices: Record<string, number[]>;
}

/** Keeps only the dates every series has a close for. */
export function alignCloses(series: { ticker: string; closes: Close[] }[]): Aligned {
  if (!series.length) return { dates: [], prices: {} };
  const maps = series.map((s) => new Map(s.closes.map((c) => [c.date, c.close])));
  const dates = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
  const prices: Record<string, number[]> = {};
  series.forEach((s, i) => (prices[s.ticker] = dates.map((d) => maps[i].get(d)!)));
  return { dates, prices };
}

/** r_t = ln(P_t / P_{t−1}); one shorter than `prices`. */
export function logReturns(prices: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i++) out.push(Math.log(prices[i] / prices[i - 1]));
  return out;
}

/** Pearson correlation of two equal-length series; NaN if either is flat
 * or there are fewer than two points. */
export function pearson(x: number[], y: number[]): number {
  const n = x.length;
  if (n < 2 || y.length !== n) return NaN;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i];
    my += y[i];
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return NaN;
  // Rounding can push |r| a hair past 1; clamp.
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

export interface Matrix {
  tickers: string[];
  /** matrix[i][j] = corr(tickers[i], tickers[j]); 1 on the diagonal. */
  matrix: number[][];
  /** Returns used, and the first and last return dates. */
  n: number;
  from: string | null;
  to: string | null;
}

/** The Pearson matrix of the `tickers`' log returns over their last
 * `window` common returns (0 = all). */
export function correlationMatrix(
  series: { ticker: string; closes: Close[] }[],
  tickers: string[],
  window: number
): Matrix {
  const picked = tickers.map((t) => series.find((s) => s.ticker === t) ?? { ticker: t, closes: [] });
  const aligned = alignCloses(picked);
  const all = tickers.map((t) => logReturns(aligned.prices[t] ?? []));
  const total = Math.max(aligned.dates.length - 1, 0);
  const n = window > 0 ? Math.min(window, total) : total;
  const returns = all.map((r) => r.slice(total - n));
  const dates = aligned.dates.slice(1).slice(total - n);
  const matrix = tickers.map((_, i) => tickers.map((_, j) => (i === j && n >= 2 ? 1 : pearson(returns[i], returns[j]))));
  return { tickers, matrix, n, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}

export interface Rolling {
  /** The last date of each window. */
  dates: string[];
  values: number[];
  window: number;
}

/** Correlation of `a` and `b`'s log returns over each trailing `window`
 * of their common returns. */
export function rollingCorrelation(a: Close[], b: Close[], window = ROLLING_WINDOW): Rolling {
  const aligned = alignCloses([
    { ticker: "a", closes: a },
    { ticker: "b", closes: b },
  ]);
  const ra = logReturns(aligned.prices.a ?? []);
  const rb = logReturns(aligned.prices.b ?? []);
  const retDates = aligned.dates.slice(1);
  const dates: string[] = [];
  const values: number[] = [];
  for (let t = window - 1; t < ra.length; t++) {
    dates.push(retDates[t]);
    values.push(pearson(ra.slice(t - window + 1, t + 1), rb.slice(t - window + 1, t + 1)));
  }
  return { dates, values, window };
}

/** The off-diagonal pairs, most to least correlated (NaN last). */
export function rankedPairs(m: Matrix): { a: string; b: string; r: number }[] {
  const out: { a: string; b: string; r: number }[] = [];
  for (let i = 0; i < m.tickers.length; i++) {
    for (let j = i + 1; j < m.tickers.length; j++) out.push({ a: m.tickers[i], b: m.tickers[j], r: m.matrix[i][j] });
  }
  return out.sort((x, y) => (Number.isNaN(x.r) ? 1 : Number.isNaN(y.r) ? -1 : y.r - x.r));
}
