/**
 * Option strategies at expiry: legs, P&L per share at a given spot,
 * breakevens and the max profit / loss. Premiums are paid (long) or
 * received (short) today and P&L at expiry ignores their financing cost
 * (no interest on the premium), as payoff diagrams usually do.
 *
 * Extend here: more strategies (strangle, butterfly, condor, collar,
 * calendar spreads with two expiries), contract multipliers and fees,
 * financing of premiums, and early exercise.
 */
import { price, type Inputs, type OptionType } from "./bs";

export interface Leg {
  type: OptionType;
  strike: number;
  /** +1 long one option, −1 short one; any real number of options. */
  quantity: number;
  /** Premium per option paid when long (received when short), ≥ 0. */
  premium: number;
}

export type StrategyKind = "long-call" | "long-put" | "straddle" | "bull-call-spread" | "bear-put-spread";

export const STRATEGIES: { kind: StrategyKind; label: string; strikes: 1 | 2 }[] = [
  { kind: "long-call", label: "Long call", strikes: 1 },
  { kind: "long-put", label: "Long put", strikes: 1 },
  { kind: "straddle", label: "Long straddle", strikes: 1 },
  { kind: "bull-call-spread", label: "Bull call spread", strikes: 2 },
  { kind: "bear-put-spread", label: "Bear put spread", strikes: 2 },
];

/**
 * The legs of `kind`, each priced with Black-Scholes-Merton at `market`
 * (its strike is replaced per leg). `k1` is the strike for one-strike
 * strategies and the lower strike of a spread; `k2` the upper strike.
 * Bull call spread: long the k1 call, short the k2 call. Bear put spread:
 * long the k2 put, short the k1 put.
 */
export function buildStrategy(kind: StrategyKind, k1: number, k2: number, market: Inputs): Leg[] {
  const leg = (type: OptionType, strike: number, quantity: number): Leg => ({
    type,
    strike,
    quantity,
    premium: price(type, { ...market, strike }),
  });
  switch (kind) {
    case "long-call":
      return [leg("call", k1, 1)];
    case "long-put":
      return [leg("put", k1, 1)];
    case "straddle":
      return [leg("call", k1, 1), leg("put", k1, 1)];
    case "bull-call-spread":
      return [leg("call", Math.min(k1, k2), 1), leg("call", Math.max(k1, k2), -1)];
    case "bear-put-spread":
      return [leg("put", Math.max(k1, k2), 1), leg("put", Math.min(k1, k2), -1)];
  }
}

/** The intrinsic value of one option at expiry. */
export function intrinsic(type: OptionType, strike: number, spot: number): number {
  return type === "call" ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);
}

/** Net premium paid today (> 0 a debit, < 0 a credit). */
export function netPremium(legs: Leg[]): number {
  return legs.reduce((s, l) => s + l.quantity * l.premium, 0);
}

/** P&L per share at expiry if the underlying ends at `spot`. */
export function pnlAtExpiry(legs: Leg[], spot: number): number {
  return legs.reduce((s, l) => s + l.quantity * (intrinsic(l.type, l.strike, spot) - l.premium), 0);
}

/** P&L per share today, if the market moved to `spot` with everything else
 * unchanged: model value of the legs minus the premiums paid. */
export function pnlToday(legs: Leg[], spot: number, market: Inputs): number {
  return legs.reduce((s, l) => s + l.quantity * (price(l.type, { ...market, spot, strike: l.strike }) - l.premium), 0);
}

/** The P&L's slope (per $1 of spot) above every strike: the net calls. */
function slopeAbove(legs: Leg[]): number {
  return legs.reduce((s, l) => s + (l.type === "call" ? l.quantity : 0), 0);
}

export interface Summary {
  netPremium: number;
  /** Spots where the expiry P&L crosses zero, ascending. */
  breakevens: number[];
  /** null: unbounded. */
  maxProfit: number | null;
  /** As a negative P&L; null: unbounded. */
  maxLoss: number | null;
}

/**
 * Breakevens and extremes of the expiry P&L. It is piecewise linear with
 * kinks only at the strikes, so it is enough to look at spot 0, every
 * strike, and the slope beyond the highest strike.
 */
export function summarize(legs: Leg[]): Summary {
  const knots = [0, ...[...new Set(legs.map((l) => l.strike))].sort((a, b) => a - b)];
  const values = knots.map((s) => pnlAtExpiry(legs, s));
  const breakevens: number[] = [];
  for (let j = 1; j < knots.length; j++) {
    const [a, b] = [values[j - 1], values[j]];
    if (a === 0 && j === 1) breakevens.push(knots[0]);
    if (b === 0) breakevens.push(knots[j]);
    else if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      breakevens.push(knots[j - 1] + ((knots[j] - knots[j - 1]) * -a) / (b - a));
    }
  }
  const slope = slopeAbove(legs);
  const last = values[values.length - 1];
  if (slope !== 0 && last !== 0 && Math.sign(slope) !== Math.sign(last)) {
    breakevens.push(knots[knots.length - 1] - last / slope);
  }
  const maxProfit = slope > 0 ? null : Math.max(...values);
  const maxLoss = slope < 0 ? null : Math.min(...values);
  return { netPremium: netPremium(legs), breakevens, maxProfit, maxLoss };
}

/** `n` evenly spaced spots from lo to hi, inclusive, plus every strike, sorted. */
export function spotGrid(lo: number, hi: number, n: number, strikes: number[] = []): number[] {
  const pts = Array.from({ length: n }, (_, j) => lo + ((hi - lo) * j) / (n - 1));
  return [...new Set([...pts, ...strikes.filter((k) => k > lo && k < hi)])].sort((a, b) => a - b);
}
