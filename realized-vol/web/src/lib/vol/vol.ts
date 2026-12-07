/**
 * Realized volatility from daily closes: close-to-close log returns,
 * rolling (moving-window) volatility, RiskMetrics-style EWMA volatility and
 * a volatility cone. Plain functions, no I/O; the page and the tests call
 * them directly. Every volatility is annualised: σ_annual = σ_daily·√P,
 * with P periods a year (252 for the ETFs, which trade on exchange days;
 * 365 for BTCUSD, which has a close every calendar day). See
 * `periodsPerYear`.
 *
 * Extend here: range-based estimators (Parkinson, Garman-Klass,
 * Rogers-Satchell, Yang-Zhang) once open/high/low are recorded; GARCH(1,1)
 * fitted by maximum likelihood; a vol forecast term structure; realized vs
 * implied (options-pricer) comparisons; overlapping-window bias corrections
 * for the cone; a calendar-aware annualisation (actual days between closes).
 */
import type { Close } from "./types";

export interface DatedValue {
  date: string;
  value: number;
}

/** Periods per year for annualising: 365 for BTCUSD (trades every day),
 * 252 otherwise. */
export function periodsPerYear(ticker: string): number {
  return ticker === "BTCUSD" ? 365 : 252;
}

/** ln(C_t / C_{t−1}) for each consecutive pair, dated by the later close. */
export function logReturns(closes: Close[]): DatedValue[] {
  const out: DatedValue[] = [];
  for (let t = 1; t < closes.length; t++) {
    const [a, b] = [closes[t - 1].close, closes[t].close];
    if (!(a > 0 && b > 0)) throw new RangeError(`non-positive close near ${closes[t].date}`);
    out.push({ date: closes[t].date, value: Math.log(b / a) });
  }
  return out;
}

/** Sample standard deviation (n − 1) of xs[from..to), mean subtracted. */
export function sampleStdev(xs: number[], from = 0, to = xs.length): number {
  const n = to - from;
  if (n < 2) return NaN;
  let mean = 0;
  for (let i = from; i < to; i++) mean += xs[i];
  mean /= n;
  let ss = 0;
  for (let i = from; i < to; i++) ss += (xs[i] - mean) ** 2;
  return Math.sqrt(ss / (n - 1));
}

/**
 * Rolling close-to-close volatility: for each day with `window` returns up
 * to and including it, the sample stdev of those returns × √P. The first
 * point is dated at the window-th return.
 */
export function rollingVol(returns: DatedValue[], window: number, ppy: number): DatedValue[] {
  if (!(Number.isInteger(window) && window >= 2)) throw new RangeError("window must be an integer ≥ 2");
  const xs = returns.map((r) => r.value);
  const scale = Math.sqrt(ppy);
  const out: DatedValue[] = [];
  for (let t = window; t <= xs.length; t++) {
    out.push({ date: returns[t - 1].date, value: sampleStdev(xs, t - window, t) * scale });
  }
  return out;
}

/**
 * EWMA volatility (RiskMetrics, zero mean): v_t = λ·v_{t−1} + (1 − λ)·r_t²,
 * the variance after observing day t's return. Seeded with the mean of r²
 * over the first `seed` returns; the first point is that seed, dated at the
 * seed-th return. Returns √(v_t·P).
 */
export function ewmaVol(returns: DatedValue[], ppy: number, lambda = 0.94, seed = 20): DatedValue[] {
  if (!(lambda > 0 && lambda < 1)) throw new RangeError("lambda must be in (0, 1)");
  if (returns.length < seed || seed < 1) return [];
  let v = 0;
  for (let i = 0; i < seed; i++) v += returns[i].value ** 2;
  v /= seed;
  const out: DatedValue[] = [{ date: returns[seed - 1].date, value: Math.sqrt(v * ppy) }];
  for (let t = seed; t < returns.length; t++) {
    v = lambda * v + (1 - lambda) * returns[t].value ** 2;
    out.push({ date: returns[t].date, value: Math.sqrt(v * ppy) });
  }
  return out;
}

/** The p-quantile (0..1) of ascending `sorted`, linear interpolation
 * between order statistics (Hyndman-Fan type 7, numpy's default). */
export function quantile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

export interface ConeRow {
  window: number;
  /** How many (overlapping) windows the statistics cover. */
  count: number;
  min: number;
  q25: number;
  median: number;
  q75: number;
  max: number;
  /** The most recent window's volatility. */
  latest: number;
}

/** The volatility cone: for each window length, the distribution of its
 * rolling volatility over the whole history. Windows longer than the
 * history are left out. */
export function volCone(returns: DatedValue[], windows: number[], ppy: number): ConeRow[] {
  return windows
    .filter((w) => w <= returns.length)
    .map((window) => {
      const vols = rollingVol(returns, window, ppy).map((d) => d.value);
      const sorted = [...vols].sort((a, b) => a - b);
      return {
        window,
        count: vols.length,
        min: sorted[0],
        q25: quantile(sorted, 0.25),
        median: quantile(sorted, 0.5),
        q75: quantile(sorted, 0.75),
        max: sorted[sorted.length - 1],
        latest: vols[vols.length - 1],
      };
    });
}

export const ROLLING_WINDOWS = [20, 60, 120];
export const CONE_WINDOWS = [10, 20, 60, 120, 250];
export const LAMBDA = 0.94;

export interface VolView {
  ticker: string;
  periodsPerYear: number;
  firstDate: string;
  asOf: string;
  returns: number;
  rolling: { window: number; series: DatedValue[] }[];
  ewma: DatedValue[];
  cone: ConeRow[];
  /** Full-sample stdev of daily returns × √P. */
  fullSample: number;
}

export type VolResult = { ok: true; view: VolView } | { ok: false; error: string };

/** The page's view model for one ticker. */
export function computeVol(
  ticker: string,
  closes: Close[],
  ppy = periodsPerYear(ticker),
  windows = ROLLING_WINDOWS,
  coneWindows = CONE_WINDOWS,
  lambda = LAMBDA
): VolResult {
  if (closes.length < Math.max(...windows) + 1) {
    return { ok: false, error: `${ticker}: ${closes.length} closes, too few for a ${Math.max(...windows)}-day window` };
  }
  try {
    const returns = logReturns(closes);
    return {
      ok: true,
      view: {
        ticker,
        periodsPerYear: ppy,
        firstDate: closes[0].date,
        asOf: closes[closes.length - 1].date,
        returns: returns.length,
        rolling: windows.map((window) => ({ window, series: rollingVol(returns, window, ppy) })),
        ewma: ewmaVol(returns, ppy, lambda),
        cone: volCone(returns, coneWindows, ppy),
        fullSample: sampleStdev(returns.map((r) => r.value)) * Math.sqrt(ppy),
      },
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
