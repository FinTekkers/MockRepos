/**
 * MockRepos credit-spread: copied from yield-curve/web/src/lib/curve/ unchanged.
 *
 * The curve: bootstrapped zero rates, par yields and 1-year forward rates.
 *
 * Conventions (one set for the whole curve):
 * - time t in years = actual days from settlement / 365;
 * - rates are semiannually compounded decimals, so a discount factor is
 *   DF(t) = (1 + z(t)/2)^(−2t);
 * - z(t) is linear in t between nodes and flat beyond the first and last
 *   node ("linear interpolation on yield").
 *
 * Bootstrap: benchmarks are taken in maturity order. For each, the zero
 * rate at its maturity is the one that, with the nodes already found and
 * linear interpolation in between, discounts its cash flows to its dirty
 * price. A bill (one cash flow) gives its node directly; a note or bond's
 * coupons before the last node use the earlier nodes, and those in a gap
 * (e.g. 10y to 20y) move with the new node. Each benchmark reprices exactly.
 *
 * Extend here: other interpolations (log-linear discount factors, monotone
 * convex, a fitted Nelson-Siegel-Svensson or smoothing spline over all
 * securities rather than an exact fit to a few), continuous compounding,
 * or bid/ask prices.
 */
import { couponSchedule, solve } from "./bond";
import { yearsBetween } from "./dates";
import type { Treasury } from "./types";

export interface Node {
  t: number;
  rate: number;
}

export interface Point {
  t: number;
  rate: number;
}

/** Linear interpolation on `nodes` (sorted by t), flat at both ends. */
export function interpolate(nodes: readonly Node[], t: number): number {
  if (!nodes.length) throw new Error("interpolate: no nodes");
  if (t <= nodes[0].t) return nodes[0].rate;
  const last = nodes[nodes.length - 1];
  if (t >= last.t) return last.rate;
  let i = 1;
  while (nodes[i].t < t) i++;
  const a = nodes[i - 1];
  const b = nodes[i];
  return a.rate + ((b.rate - a.rate) * (t - a.t)) / (b.t - a.t);
}

/** Discount factor for a semiannual zero rate over t years. */
export const discountFactor = (rate: number, t: number) => (1 + rate / 2) ** (-2 * t);

/** Semiannual zero rate from a discount factor over t years. */
export const zeroFromDiscount = (df: number, t: number) => 2 * (df ** (-1 / (2 * t)) - 1);

/** DF(t) on a zero curve. */
export function discount(nodes: readonly Node[], t: number): number {
  return t <= 0 ? 1 : discountFactor(interpolate(nodes, t), t);
}

export interface Benchmark {
  security: Treasury;
  /** Dirty price per 100: clean + accrued. */
  dirty: number;
}

/** Present value per 100 of a security's remaining cash flows. */
export function presentValue(nodes: readonly Node[], t: Treasury, settle: string): number {
  return couponSchedule(t, settle).flows.reduce(
    (pv, cf) => pv + cf.amount * discount(nodes, yearsBetween(settle, cf.date)),
    0
  );
}

/** The zero curve's nodes, one per benchmark maturity (see above). */
export function bootstrap(benchmarks: readonly Benchmark[], settle: string): Node[] {
  const sorted = [...benchmarks].sort(
    (a, b) => yearsBetween(settle, a.security.maturityDate) - yearsBetween(settle, b.security.maturityDate)
  );
  const nodes: Node[] = [];
  for (const b of sorted) {
    const t = yearsBetween(settle, b.security.maturityDate);
    if (t <= 0) continue;
    if (nodes.length && t <= nodes[nodes.length - 1].t) continue; // same maturity: keep the first
    const rate = solve((z) => presentValue([...nodes, { t, rate: z }], b.security, settle) - b.dirty);
    nodes.push({ t, rate });
  }
  return nodes;
}

/**
 * Par yield for maturity T: the semiannual coupon c of a bond (coupons at
 * T, T − ½, … > 0) whose clean price is 100, i.e. whose dirty price is 100
 * plus the accrued part of a short first period of length t₁ < ½:
 *   c/2 · (Σ DF(tᵢ) − (½ − t₁)/½) + DF(T) = 1.
 * Up to six months there is one cash flow, and the par yield is the zero
 * rate.
 */
export function parYield(nodes: readonly Node[], T: number): number {
  if (T <= 0.5) return interpolate(nodes, T);
  let annuity = 0;
  let first = T;
  for (let t = T; t > 1e-9; t -= 0.5) {
    annuity += discount(nodes, t);
    first = t;
  }
  const accruedFraction = (0.5 - first) / 0.5;
  return (2 * (1 - discount(nodes, T))) / (annuity - accruedFraction);
}

/** The 1-year forward rate starting at t (semiannual): DF(t)/DF(t+1). */
export function forwardRate(nodes: readonly Node[], t: number, tenor = 1): number {
  const ratio = discount(nodes, t) / discount(nodes, t + tenor);
  return 2 * (ratio ** (1 / (2 * tenor)) - 1);
}

/** A curve sampled on a grid, for the chart. */
export function sample(f: (t: number) => number, from: number, to: number, step = 0.25): Point[] {
  const out: Point[] = [];
  for (let t = from; t <= to + 1e-9; t += step) out.push({ t: Math.round(t * 1e6) / 1e6, rate: f(t) });
  return out;
}
