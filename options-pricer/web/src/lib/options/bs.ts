/**
 * Black-Scholes-Merton pricing for European options on an asset paying a
 * continuous dividend yield q: prices, greeks, implied volatility and the
 * put-call parity check. Plain functions, no I/O; the page and the tests
 * call them directly.
 *
 * Conventions (all inputs are annual, decimals, continuous compounding):
 *   S spot, K strike, T years to expiry, r risk-free rate, q dividend
 *   yield, sigma volatility.
 *   d1 = [ln(S/K) + (r − q + σ²/2)T] / (σ√T),  d2 = d1 − σ√T
 *   call = S e^(−qT) N(d1) − K e^(−rT) N(d2)
 *   put  = K e^(−rT) N(−d2) − S e^(−qT) N(−d1)
 * Greeks are returned in raw units (vega and rho per 1.00 of vol / rate,
 * theta per year). `perUnit` converts to the usual display units (per vol
 * point, per 1% rate, per calendar day).
 *
 * Extend here: American exercise (binomial tree or Barone-Adesi-Whaley),
 * discrete dividends (escrowed-dividend spot), a term structure of rates
 * (discount factor from a SOFR OIS curve instead of one flat rate), a vol
 * surface / smile per strike, second-order greeks (vanna, volga, charm),
 * and business-day time (trading days, expiry cut-off times).
 */

export type OptionType = "call" | "put";

export interface Inputs {
  spot: number;
  strike: number;
  /** Years to expiry. */
  T: number;
  /** Continuously compounded risk-free rate, e.g. 0.05. */
  r: number;
  /** Continuous dividend yield, e.g. 0.013. */
  q: number;
  /** Volatility, e.g. 0.2. */
  sigma: number;
}

export interface Greeks {
  price: number;
  delta: number;
  gamma: number;
  /** Per 1.00 change in sigma. */
  vega: number;
  /** Per year. */
  theta: number;
  /** Per 1.00 change in r. */
  rho: number;
}

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** Standard normal density. */
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

/**
 * Standard normal CDF by Marsaglia's Taylor series (J. Stat. Software 11(4),
 * 2004): Φ(x) = ½ + φ(x)·(x + x³/3 + x⁵/(3·5) + …), absolute error about
 * 1e-15 (absolute, so the far tails are only good to ~1e-16). Beyond |x| = 37 the result is 0 or 1 in double precision.
 */
export function normCdf(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x < -37) return 0;
  if (x > 37) return 1;
  let sum = x;
  let term = x;
  const x2 = x * x;
  for (let i = 3; i < 1000; i += 2) {
    term *= x2 / i;
    const next = sum + term;
    if (next === sum) break;
    sum = next;
  }
  return Math.min(1, Math.max(0, 0.5 + sum * normPdf(x)));
}

/** Throws on inputs the formulas cannot take. */
export function validate(i: Inputs): void {
  const bad: string[] = [];
  if (!(i.spot > 0)) bad.push("spot must be > 0");
  if (!(i.strike > 0)) bad.push("strike must be > 0");
  if (!(i.T > 0)) bad.push("time to expiry must be > 0");
  if (!(i.sigma > 0)) bad.push("volatility must be > 0");
  if (!Number.isFinite(i.r)) bad.push("rate must be a number");
  if (!Number.isFinite(i.q)) bad.push("dividend yield must be a number");
  if (bad.length) throw new RangeError(bad.join("; "));
}

export function d1d2(i: Inputs): { d1: number; d2: number } {
  const sd = i.sigma * Math.sqrt(i.T);
  const d1 = (Math.log(i.spot / i.strike) + (i.r - i.q + 0.5 * i.sigma * i.sigma) * i.T) / sd;
  return { d1, d2: d1 - sd };
}

/** The option's price. */
export function price(type: OptionType, i: Inputs): number {
  validate(i);
  const { d1, d2 } = d1d2(i);
  const fs = i.spot * Math.exp(-i.q * i.T);
  const fk = i.strike * Math.exp(-i.r * i.T);
  return type === "call" ? fs * normCdf(d1) - fk * normCdf(d2) : fk * normCdf(-d2) - fs * normCdf(-d1);
}

/** Price and first-order greeks, raw units (see the header). */
export function greeks(type: OptionType, i: Inputs): Greeks {
  validate(i);
  const { d1, d2 } = d1d2(i);
  const sqrtT = Math.sqrt(i.T);
  const dq = Math.exp(-i.q * i.T);
  const dr = Math.exp(-i.r * i.T);
  const pdf = normPdf(d1);
  const gamma = (dq * pdf) / (i.spot * i.sigma * sqrtT);
  const vega = i.spot * dq * pdf * sqrtT;
  const decay = (-i.spot * dq * pdf * i.sigma) / (2 * sqrtT);
  if (type === "call") {
    const Nd1 = normCdf(d1);
    const Nd2 = normCdf(d2);
    return {
      price: i.spot * dq * Nd1 - i.strike * dr * Nd2,
      delta: dq * Nd1,
      gamma,
      vega,
      theta: decay - i.r * i.strike * dr * Nd2 + i.q * i.spot * dq * Nd1,
      rho: i.strike * i.T * dr * Nd2,
    };
  }
  const Nmd1 = normCdf(-d1);
  const Nmd2 = normCdf(-d2);
  return {
    price: i.strike * dr * Nmd2 - i.spot * dq * Nmd1,
    delta: -dq * Nmd1,
    gamma,
    vega,
    theta: decay + i.r * i.strike * dr * Nmd2 - i.q * i.spot * dq * Nmd1,
    rho: -i.strike * i.T * dr * Nmd2,
  };
}

/** Greeks in display units: vega per vol point, rho per 1% rate, theta per
 * calendar day (365). */
export function perUnit(g: Greeks): Greeks {
  return { ...g, vega: g.vega / 100, rho: g.rho / 100, theta: g.theta / 365 };
}

/** No-arbitrage bounds of a European option's price. */
export function priceBounds(type: OptionType, i: Omit<Inputs, "sigma">): { lower: number; upper: number } {
  const fs = i.spot * Math.exp(-i.q * i.T);
  const fk = i.strike * Math.exp(-i.r * i.T);
  return type === "call"
    ? { lower: Math.max(fs - fk, 0), upper: fs }
    : { lower: Math.max(fk - fs, 0), upper: fk };
}

export type ImpliedVol =
  | { ok: true; sigma: number; iterations: number; method: "newton" | "bisection" }
  | { ok: false; error: string };

const IV_LOW = 1e-6;
const IV_HIGH = 5;

/**
 * The volatility at which the model price equals `target`.
 *
 * Newton-Raphson from σ₀ = √(2|ln(F/K)|/T) (the Manaster-Koehler start,
 * floored at 0.1), keeping a bracket [lo, hi] that always contains the
 * root (price rises with σ). A Newton step that leaves the bracket, or a
 * vega too small to divide by (deep in or out of the money), switches to
 * bisection on the bracket. Stops when |price − target| < tol (absolute,
 * default 1e-10). `opts.start` overrides the starting σ (mainly for tests).
 */
export function impliedVol(
  type: OptionType,
  target: number,
  i: Omit<Inputs, "sigma">,
  opts: { tol?: number; maxIter?: number; start?: number } = {}
): ImpliedVol {
  const { tol = 1e-10, maxIter = 200 } = opts;
  if (!(i.spot > 0 && i.strike > 0 && i.T > 0) || !Number.isFinite(target)) {
    return { ok: false, error: "spot, strike and time to expiry must be > 0 and the price a number" };
  }
  const { lower, upper } = priceBounds(type, i);
  if (target <= lower || target >= upper) {
    return {
      ok: false,
      error: `price ${target.toFixed(4)} is outside the no-arbitrage range (${lower.toFixed(4)}, ${upper.toFixed(4)})`,
    };
  }
  const at = (sigma: number) => greeks(type, { ...i, sigma });
  let lo = IV_LOW;
  let hi = IV_HIGH;
  if (at(hi).price < target) return { ok: false, error: `implied volatility above ${IV_HIGH * 100}%` };
  if (at(lo).price > target) return { ok: false, error: `implied volatility below ${IV_LOW * 100}%` };

  const F = i.spot * Math.exp((i.r - i.q) * i.T);
  let sigma = opts.start ?? Math.max(0.1, Math.sqrt((2 * Math.abs(Math.log(F / i.strike))) / i.T));
  if (!(sigma > lo && sigma < hi)) sigma = 0.5 * (lo + hi);
  let usedBisection = false;
  for (let n = 1; n <= maxIter; n++) {
    const g = at(sigma);
    const diff = g.price - target;
    if (Math.abs(diff) < tol) return { ok: true, sigma, iterations: n, method: usedBisection ? "bisection" : "newton" };
    if (diff > 0) hi = sigma;
    else lo = sigma;
    const step = g.vega > 1e-12 ? sigma - diff / g.vega : NaN;
    if (Number.isFinite(step) && step > lo && step < hi) {
      sigma = step;
    } else {
      usedBisection = true;
      sigma = 0.5 * (lo + hi);
    }
    if (hi - lo < 1e-15) return { ok: true, sigma, iterations: n, method: "bisection" };
  }
  return { ok: false, error: `no convergence in ${maxIter} iterations` };
}

export interface Parity {
  /** C − P. */
  lhs: number;
  /** S e^(−qT) − K e^(−rT). */
  rhs: number;
  /** lhs − rhs: 0 when the two prices are consistent. */
  gap: number;
}

/** Put-call parity for European options: C − P = S e^(−qT) − K e^(−rT). */
export function parity(call: number, put: number, i: Omit<Inputs, "sigma">): Parity {
  const lhs = call - put;
  const rhs = i.spot * Math.exp(-i.q * i.T) - i.strike * Math.exp(-i.r * i.T);
  return { lhs, rhs, gap: lhs - rhs };
}

/**
 * A SOFR fixing (percent, ACT/360 simple, overnight) as the continuously
 * compounded annual rate the formulas use: r = (365/1)·ln(1 + s/360).
 * Treating one overnight fixing as the rate to expiry is a simplification
 * (no term structure).
 */
export function sofrToContinuous(sofrPercent: number): number {
  return 365 * Math.log(1 + sofrPercent / 100 / 360);
}
