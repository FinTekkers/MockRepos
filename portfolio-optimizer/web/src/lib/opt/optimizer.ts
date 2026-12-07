/**
 * The portfolio-optimizer starter's core: plain functions, no I/O. The page
 * calls estimate, minVariance, maxSharpe and frontier; each step is exported
 * and tested on its own.
 *
 * Conventions (see the README):
 * - Series are aligned on the dates they all share (listwise). Returns are
 *   simple daily returns P_t / P_{t−1} − 1 between consecutive common dates,
 *   so BTCUSD's weekend move lands on Monday, as for the equities.
 * - Annualised: mean × 252, covariance × 252 (sample covariance, n − 1).
 * - Long-only, fully invested: Σw = 1 and 0 ≤ w_i ≤ cap_i. Caps must allow a
 *   full portfolio (Σcap ≥ 1).
 * - The solver minimises ½ wᵀΣw − t μᵀw over that box-and-budget set:
 *   accelerated projected gradient (FISTA with restart) finds which weights
 *   sit at 0 or at their cap, then a small KKT solve on that active set gives
 *   the exact optimum, accepted only if every KKT condition holds. t = 0 is
 *   the minimum-variance portfolio; increasing t walks up the efficient
 *   frontier. The projection onto the capped simplex is exact.
 * - Risk-free rate: the SOFR fixing (ACT/360 simple) converted to an
 *   ACT/365 simple annual rate (× 365/360), to sit beside the ×252 means.
 *
 * Extend here: shrinkage covariance (Ledoit-Wolf) and shrunk or
 * equilibrium (Black-Litterman) expected returns instead of raw sample
 * means; log or excess returns; per-asset floors, group or sector limits,
 * turnover and transaction-cost terms; a critical-line algorithm for exact
 * frontier corner portfolios; a proper active-set or interior-point QP
 * solver for large universes; resampled frontiers for estimation error.
 */
import type { Close } from "./types";

/** Returns per window choice; 0 = every common return. */
export const WINDOWS = [
  { label: "6M", days: 126 },
  { label: "1Y", days: 252 },
  { label: "2Y", days: 504 },
  { label: "All", days: 0 },
] as const;

/** Trading days a year, for annualising daily returns. */
export const PERIODS_PER_YEAR = 252;

// ---------------------------------------------------------------- inputs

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

/** r_t = P_t / P_{t−1} − 1; one shorter than `prices`. */
export function simpleReturns(prices: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i++) out.push(prices[i] / prices[i - 1] - 1);
  return out;
}

export interface Estimate {
  tickers: string[];
  /** Annualised mean simple return per ticker. */
  mu: number[];
  /** Annualised sample covariance matrix. */
  cov: number[][];
  /** Returns used, and the first and last return dates. */
  n: number;
  from: string | null;
  to: string | null;
}

/** Annualised means and covariance of the `tickers`' last `window` common
 * daily returns (0 = all). */
export function estimate(
  series: { ticker: string; closes: Close[] }[],
  tickers: string[],
  window: number,
  periodsPerYear = PERIODS_PER_YEAR
): Estimate {
  const picked = tickers.map((t) => series.find((s) => s.ticker === t) ?? { ticker: t, closes: [] });
  const aligned = alignCloses(picked);
  const total = Math.max(aligned.dates.length - 1, 0);
  const n = window > 0 ? Math.min(window, total) : total;
  const returns = tickers.map((t) => simpleReturns(aligned.prices[t] ?? []).slice(total - n));
  const dates = aligned.dates.slice(1).slice(total - n);
  const means = returns.map((r) => r.reduce((a, b) => a + b, 0) / (n || 1));
  const cov = tickers.map((_, i) =>
    tickers.map((_, j) => {
      if (n < 2) return NaN;
      let s = 0;
      for (let k = 0; k < n; k++) s += (returns[i][k] - means[i]) * (returns[j][k] - means[j]);
      return (s / (n - 1)) * periodsPerYear;
    })
  );
  return {
    tickers,
    mu: means.map((m) => (n ? m * periodsPerYear : NaN)),
    cov,
    n,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
  };
}

/** SOFR in percent (ACT/360 simple) → a decimal ACT/365 simple rate. */
export const sofrToAnnual = (sofrPercent: number): number => (sofrPercent / 100) * (365 / 360);

// ---------------------------------------------------------------- algebra

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const matVec = (m: number[][], v: number[]) => m.map((row) => dot(row, v));

export interface PortfolioStats {
  ret: number;
  vol: number;
  /** (ret − rf) / vol; NaN when vol is 0. */
  sharpe: number;
}

export function portfolioStats(w: number[], mu: number[], cov: number[][], rf = 0): PortfolioStats {
  const ret = dot(w, mu);
  const vol = Math.sqrt(Math.max(dot(w, matVec(cov, w)), 0));
  return { ret, vol, sharpe: vol > 0 ? (ret - rf) / vol : NaN };
}

/** Per-asset caps as an array; a number caps every asset the same. */
export function capsFor(n: number, cap: number | number[]): number[] {
  const caps = typeof cap === "number" ? new Array(n).fill(cap) : cap;
  if (caps.length !== n) throw new Error(`expected ${n} caps, got ${caps.length}`);
  if (caps.some((c) => !(c >= 0))) throw new Error("caps must be non-negative");
  if (caps.reduce((a, b) => a + b, 0) < 1 - 1e-12) {
    throw new Error("caps sum to less than 100%: no fully invested portfolio fits");
  }
  return caps;
}

/**
 * The Euclidean projection of `v` onto {w : Σw = 1, 0 ≤ w_i ≤ cap_i}:
 * w_i = clip(v_i − τ, 0, cap_i) for the τ that makes the weights sum to 1.
 * Σ clip(v_i − τ) is piecewise linear and non-increasing in τ, with kinks at
 * v_i and v_i − cap_i; τ is found exactly on the segment that crosses 1.
 */
export function projectCappedSimplex(v: number[], caps: number[]): number[] {
  const clip = (x: number, i: number) => Math.min(Math.max(x, 0), caps[i]);
  const total = (tau: number) => v.reduce((s, x, i) => s + clip(x - tau, i), 0);
  const kinks = [...new Set(v.flatMap((x, i) => [x, x - caps[i]]))].sort((a, b) => a - b);
  // total(kinks[0]) = Σcap ≥ 1 and total(last kink) = 0 < 1.
  let tau = kinks[0];
  for (let k = 1; k < kinks.length; k++) {
    const a = kinks[k - 1];
    const b = kinks[k];
    const ga = total(a);
    const gb = total(b);
    if (gb <= 1) {
      tau = ga === gb ? a : a + ((ga - 1) * (b - a)) / (ga - gb);
      break;
    }
  }
  return v.map((x, i) => clip(x - tau, i));
}

export interface Solution {
  w: number[];
  iterations: number;
  /** True when the answer passed the exact KKT check (see polish). */
  exact: boolean;
}

export interface SolveOptions {
  /** Starting weights (e.g. a neighbouring frontier point). */
  start?: number[];
  maxIter?: number;
}

/** Solves A x = b by Gaussian elimination with partial pivoting; null if
 * A is singular. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-14) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

/**
 * The exact optimum for a guessed active set, if the guess is right. Assets
 * within `eps` of 0 are fixed at 0, within `eps` of their cap at the cap
 * (the projection puts weights exactly on their bounds), and the rest
 * solve the equality-constrained KKT system
 *   [Σ_FF 1; 1ᵀ 0] [w_F; −ν] = [t μ_F − Σ_FU cap_U; 1 − Σ cap_U].
 * Returns the weights only when they satisfy every KKT condition: free
 * weights inside their bounds, and with g = Σw − tμ, g_i = ν on free
 * assets, g_i ≥ ν at 0 and g_i ≤ ν at the cap.
 */
export function polish(
  cov: number[][],
  mu: number[],
  t: number,
  caps: number[],
  guess: number[],
  eps = 0
): number[] | null {
  const n = mu.length;
  const state = guess.map((x, i) => (x <= eps ? "low" : x >= caps[i] - eps ? "cap" : "free"));
  const free = state.flatMap((s, i) => (s === "free" ? [i] : []));
  const w = state.map((s, i) => (s === "cap" ? caps[i] : 0));
  if (free.length) {
    const k = free.length;
    const A = free.map((i) => [...free.map((j) => cov[i][j]), 1]);
    A.push([...new Array(k).fill(1), 0]);
    const b = free.map((i) => t * mu[i] - cov[i].reduce((s, c, j) => s + (state[j] === "cap" ? c * caps[j] : 0), 0));
    b.push(1 - w.reduce((a, x) => a + x, 0));
    const x = solveLinear(A, b);
    if (!x) return null;
    free.forEach((i, r) => (w[i] = x[r]));
  } else if (Math.abs(w.reduce((a, x) => a + x, 0) - 1) > 1e-12) {
    return null;
  }
  const tolW = 1e-12;
  if (free.some((i) => w[i] < -tolW || w[i] > caps[i] + tolW)) return null;
  const g = matVec(cov, w).map((gi, i) => gi - t * mu[i]);
  // ν: the common gradient on the free assets (any value between the
  // bounds' gradients works when nothing is free).
  const scale = Math.max(...g.map(Math.abs), 1e-12);
  const tolG = 1e-10 * scale;
  let nu: number;
  if (free.length) nu = g[free[0]];
  else {
    const lowMin = Math.min(...g.filter((_, i) => state[i] === "low"), Infinity);
    const capMax = Math.max(...g.filter((_, i) => state[i] === "cap"), -Infinity);
    if (capMax > lowMin + tolG) return null;
    nu = Number.isFinite(capMax) ? capMax : lowMin;
  }
  for (let i = 0; i < n; i++) {
    if (state[i] === "free" && Math.abs(g[i] - nu) > tolG) return null;
    if (state[i] === "low" && g[i] < nu - tolG) return null;
    if (state[i] === "cap" && g[i] > nu + tolG) return null;
  }
  return w.map((x, i) => Math.min(Math.max(x, 0), caps[i]));
}

/**
 * Minimises ½ wᵀΣw − t μᵀw over the capped simplex: accelerated projected
 * gradient (FISTA with gradient restart) to find which weights sit at 0 or
 * at their cap, then polish() for the exact answer on that active set. The
 * step is 1/‖Σ‖_F (‖Σ‖_F ≥ the largest eigenvalue, so always safe).
 */
export function solve(cov: number[][], mu: number[], t: number, caps: number[], opts: SolveOptions = {}): Solution {
  const n = mu.length;
  const maxIter = opts.maxIter ?? 100_000;
  const L = Math.sqrt(cov.reduce((s, row) => s + dot(row, row), 0)) || 1;
  const step = 1 / L;
  const gradStep = (w: number[]) => {
    const g = matVec(cov, w);
    return projectCappedSimplex(
      w.map((x, i) => x - step * (g[i] - t * mu[i])),
      caps
    );
  };
  let x = projectCappedSimplex(opts.start ?? new Array(n).fill(1 / n), caps);
  let y = x;
  let theta = 1;
  for (let k = 0; k <= maxIter; k++) {
    if (k % 5 === 0) {
      const exact = polish(cov, mu, t, caps, x) ?? polish(cov, mu, t, caps, x, 1e-9);
      if (exact) return { w: exact, iterations: k, exact: true };
    }
    const next = gradStep(y);
    // Restart the momentum when it points uphill (O'Donoghue & Candès).
    let uphill = 0;
    for (let i = 0; i < n; i++) uphill += (y[i] - next[i]) * (next[i] - x[i]);
    const thetaNext = uphill > 0 ? 1 : (1 + Math.sqrt(1 + 4 * theta * theta)) / 2;
    const beta = uphill > 0 ? 0 : (theta - 1) / thetaNext;
    y = next.map((xi, i) => xi + beta * (xi - x[i]));
    x = next;
    theta = thetaNext;
  }
  return { w: x, iterations: maxIter, exact: false };
}

// ---------------------------------------------------------------- portfolios

export interface Portfolio extends PortfolioStats {
  w: number[];
}

const withStats = (w: number[], mu: number[], cov: number[][], rf: number): Portfolio => ({
  w,
  ...portfolioStats(w, mu, cov, rf),
});

/** The long-only, capped minimum-variance portfolio. */
export function minVariance(mu: number[], cov: number[][], cap: number | number[] = 1, rf = 0): Portfolio {
  return withStats(solve(cov, mu, 0, capsFor(mu.length, cap)).w, mu, cov, rf);
}

/** The highest-return portfolio under the caps: fill the best assets up to
 * their caps (a linear programme, so it has this greedy solution). */
export function maxReturn(mu: number[], cov: number[][], cap: number | number[] = 1, rf = 0): Portfolio {
  const caps = capsFor(mu.length, cap);
  const w = new Array(mu.length).fill(0);
  let left = 1;
  for (const i of mu.map((_, i) => i).sort((a, b) => mu[b] - mu[a])) {
    w[i] = Math.min(caps[i], left);
    left -= w[i];
  }
  return withStats(w, mu, cov, rf);
}

/** The minimum-variance portfolio with expected return `target`: bisection
 * on t, since μᵀw(t) is continuous and non-decreasing in t. `target` must
 * lie between the min-variance and max-return portfolios' returns. */
export function forTarget(
  mu: number[],
  cov: number[][],
  target: number,
  cap: number | number[] = 1,
  rf = 0,
  start?: number[]
): Portfolio {
  const caps = capsFor(mu.length, cap);
  const at = (t: number, w?: number[]) => solve(cov, mu, t, caps, { start: w }).w;
  let lo = 0;
  let wLo = at(0, start);
  if (dot(wLo, mu) >= target) return withStats(wLo, mu, cov, rf);
  const top = maxReturn(mu, cov, caps, rf);
  if (target >= top.ret) return top;
  let hi = 1;
  let wHi = at(hi, wLo);
  for (let k = 0; dot(wHi, mu) < target && k < 60; k++) {
    lo = hi;
    wLo = wHi;
    hi *= 2;
    wHi = at(hi, wHi);
  }
  for (let k = 0; k < 60 && hi - lo > 1e-12 * hi; k++) {
    const mid = (lo + hi) / 2;
    const w = at(mid, wLo);
    if (dot(w, mu) < target) [lo, wLo] = [mid, w];
    else [hi, wHi] = [mid, w];
  }
  return withStats(wHi, mu, cov, rf);
}

/** `points` portfolios evenly spaced in expected return, from the
 * minimum-variance portfolio to the maximum-return one. */
export function frontier(mu: number[], cov: number[][], cap: number | number[] = 1, rf = 0, points = 30): Portfolio[] {
  const caps = capsFor(mu.length, cap);
  const low = minVariance(mu, cov, caps, rf);
  const high = maxReturn(mu, cov, caps, rf);
  if (points < 2 || high.ret - low.ret <= 1e-12) return [low];
  const out: Portfolio[] = [low];
  for (let k = 1; k < points - 1; k++) {
    const target = low.ret + ((high.ret - low.ret) * k) / (points - 1);
    out.push(forTarget(mu, cov, target, caps, rf, out[k - 1].w));
  }
  out.push(high);
  return out;
}

/**
 * The maximum-Sharpe (tangency) portfolio under the caps, or null when no
 * asset's expected return beats `rf`. Along the efficient frontier the
 * Sharpe ratio rises then falls (the tangent from (0, rf) to a concave
 * curve), so: a coarse scan over t to bracket the peak, golden-section
 * search on t inside the bracket, then polishSharpe for the exact answer on
 * the face the search found.
 */
export function maxSharpe(mu: number[], cov: number[][], rf: number, cap: number | number[] = 1): Portfolio | null {
  const caps = capsFor(mu.length, cap);
  if (!mu.some((m) => m > rf)) return null;
  const sharpeAt = (t: number, start?: number[]) => {
    const w = solve(cov, mu, t, caps, { start }).w;
    return { t, w, s: portfolioStats(w, mu, cov, rf).sharpe };
  };
  // t from 0 up to where the solution is the max-return corner.
  const scale = Math.max(...cov.map((r, i) => r[i])) / Math.max(...mu.map(Math.abs), 1e-12);
  const grid = [sharpeAt(0)];
  for (let k = 0; k <= 48; k++) grid.push(sharpeAt(scale * 1e-3 * Math.pow(10, k / 8), grid[grid.length - 1].w));
  let best = 0;
  grid.forEach((g, i) => {
    if (g.s > grid[best].s) best = i;
  });
  let a = grid[Math.max(best - 1, 0)].t;
  let b = grid[Math.min(best + 1, grid.length - 1)].t;
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = sharpeAt(b - phi * (b - a), grid[best].w);
  let d = sharpeAt(a + phi * (b - a), grid[best].w);
  for (let k = 0; k < 100 && b - a > 1e-14 * Math.max(b, 1e-12); k++) {
    if (c.s >= d.s) {
      b = d.t;
      d = c;
      c = sharpeAt(b - phi * (b - a), c.w);
    } else {
      a = c.t;
      c = d;
      d = sharpeAt(a + phi * (b - a), d.w);
    }
  }
  const corner = maxReturn(mu, cov, caps, rf);
  const top = [grid[best], c, d, { t: Infinity, w: corner.w, s: corner.sharpe }].reduce((x, y) => (y.s > x.s ? y : x));
  // The Sharpe ratio is flat at its peak, so the search pins the weights to
  // only ~1e-8; finish in closed form on the face the search landed on.
  for (const eps of [0, 1e-6]) {
    const exact = polishSharpe(cov, mu, rf, caps, top.w, eps);
    if (exact && portfolioStats(exact, mu, cov, rf).sharpe >= top.s - 1e-12) return withStats(exact, mu, cov, rf);
  }
  return withStats(top.w, mu, cov, rf);
}

/**
 * The exact maximum-Sharpe portfolio on the face of `guess` (weights within
 * `eps` of 0 or of their cap held there), or null if it leaves the face. On
 * the face, stationarity gives Σ_F·w = a μ_F + c 1 with Σw = 1: a line
 * w₀ + a·d. Along it the Sharpe ratio is (P + Qa)/√(R + 2Sa + Ua²), which
 * peaks at a = (QR − PS)/(PU − QS).
 */
export function polishSharpe(
  cov: number[][],
  mu: number[],
  rf: number,
  caps: number[],
  guess: number[],
  eps = 0
): number[] | null {
  const n = mu.length;
  const state = guess.map((x, i) => (x <= eps ? "low" : x >= caps[i] - eps ? "cap" : "free"));
  const free = state.flatMap((st, i) => (st === "free" ? [i] : []));
  const base = state.map((st, i) => (st === "cap" ? caps[i] : 0));
  const left = 1 - base.reduce((a, x) => a + x, 0);
  if (free.length <= 1) {
    if (free.length === 1) base[free[0]] = left;
    else if (Math.abs(left) > 1e-12) return null;
    return base;
  }
  const A = free.map((i) => free.map((j) => cov[i][j]));
  const fixed = free.map((i) => cov[i].reduce((acc, c, j) => acc + c * base[j], 0));
  const p = solveLinear(A, fixed.map((x) => -x));
  const one = solveLinear(A, free.map(() => 1));
  const m = solveLinear(A, free.map((i) => mu[i]));
  if (!p || !one || !m) return null;
  const s1 = one.reduce((a, x) => a + x, 0);
  const c0 = (left - p.reduce((a, x) => a + x, 0)) / s1;
  const ca = -m.reduce((a, x) => a + x, 0) / s1;
  const w0 = [...base];
  const d = new Array(n).fill(0);
  free.forEach((i, k) => {
    w0[i] = p[k] + c0 * one[k];
    d[i] = m[k] + ca * one[k];
  });
  const P = dot(w0, mu) - rf;
  const Q = dot(d, mu);
  const R = dot(w0, matVec(cov, w0));
  const S = dot(w0, matVec(cov, d));
  const U = dot(d, matVec(cov, d));
  const den = P * U - Q * S;
  if (Math.abs(den) < 1e-300) return null;
  const a = (Q * R - P * S) / den;
  const w = w0.map((x, i) => x + a * d[i]);
  if (free.some((i) => w[i] < -1e-12 || w[i] > caps[i] + 1e-12)) return null;
  return w.map((x, i) => Math.min(Math.max(x, 0), caps[i]));
}

/**
 * Closed form for two assets, no caps: the minimum-variance weight of the
 * first asset, (σ₂² − σ₁₂) / (σ₁² + σ₂² − 2σ₁₂), clipped to [0, 1] for
 * long-only. Used to check the solver.
 */
export function twoAssetMinVarianceWeight(cov: number[][]): number {
  const [[s11, s12], [, s22]] = cov;
  const denom = s11 + s22 - 2 * s12;
  if (denom <= 0) return 0.5;
  return Math.min(Math.max((s22 - s12) / denom, 0), 1);
}
