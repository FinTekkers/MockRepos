/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * estimates and portfolios the page renders from it. Expected figures come
 * from an independent Python computation over the data/ lines' readable
 * "price" fields: statistics.covariance for the inputs, and an exhaustive
 * search over the faces of the capped simplex for each portfolio (see
 * scripts/check_figures.py and the README, Verification).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadOptimizer, TICKERS } from "$lib/server/optimizer";
import {
  estimate,
  frontier,
  maxSharpe,
  minVariance,
  portfolioStats,
  sofrToAnnual,
  twoAssetMinVarianceWeight,
  type Portfolio,
} from "$lib/opt/optimizer";
import type { OptPageData } from "$lib/opt/types";

let stop: () => void;
let data: OptPageData;
let rf: number;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadOptimizer(searches);
  rf = sofrToAnnual(data.riskFree.sofrPercent!);
});
afterAll(() => stop?.());

const ALL = [...TICKERS];
const LONG = ["SPY", "XLK", "TQQQ", "BTCUSD"];

function expectWeights(p: Portfolio | null, expected: number[], digits = 9) {
  expect(p).not.toBeNull();
  expect(p!.w).toHaveLength(expected.length);
  p!.w.forEach((w, i) => expect(w, `weight ${i}`).toBeCloseTo(expected[i], digits));
}

/** No feasible transfer of 0.1% (or 1e-6) between two assets improves `f`:
 * a first-order optimality check that does not use the solver. */
function noImprovingTransfer(w: number[], cap: number, f: (w: number[]) => number, better: (a: number, b: number) => boolean) {
  const base = f(w);
  for (const step of [1e-3, 1e-6]) {
    for (let i = 0; i < w.length; i++) {
      for (let j = 0; j < w.length; j++) {
        if (i === j) continue;
        const d = Math.min(step, w[i], cap - w[j]);
        if (d <= 0) continue;
        const v = [...w];
        v[i] -= d;
        v[j] += d;
        expect(better(f(v), base), `move ${d} from ${i} to ${j}`).toBe(false);
      }
    }
  }
}

describe("loadOptimizer", () => {
  test("reads every ticker's closes and the latest SOFR fixing", () => {
    expect(data.series.map((s) => s.ticker)).toEqual(ALL);
    expect(data.series.map((s) => s.closes.length)).toEqual([755, 755, 755, 1101, 289, 289]);
    expect(data.series.every((s) => !s.error)).toBe(true);
    expect(data.riskFree).toEqual({ date: "2026-12-04", sofrPercent: 3.91 });
    expect(rf).toBeCloseTo(0.0396430556, 10);
  });

  test("a failing service marks each ticker and the rate unavailable instead of failing the page", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadOptimizer(failing);
    expect(d.series.every((s) => s.error === "down" && s.closes.length === 0)).toBe(true);
    expect(d.riskFree).toEqual({ date: null, sofrPercent: null, error: "down" });
  });
});

describe("all six assets, 1Y (252 returns to 4 Dec 2026)", () => {
  const e = () => estimate(data.series, ALL, 252);

  test("annualised means and volatilities", () => {
    const est = e();
    expect([est.n, est.from, est.to]).toEqual([252, "2025-12-04", "2026-12-04"]);
    const mu = [0.0846619657, 0.1578301115, 0.1304074417, -0.6152271483, 0.2303872903, -0.1229505297];
    const vol = [0.150623203, 0.3137563192, 0.6945976145, 0.4610339924, 0.2492243617, 0.5286122702];
    est.mu.forEach((m, i) => expect(m).toBeCloseTo(mu[i], 9));
    est.cov.forEach((row, i) => expect(Math.sqrt(row[i])).toBeCloseTo(vol[i], 9));
  });

  test("no cap: min variance is 83.3% SPY / 16.7% AAPL; max Sharpe 20.9% XLK / 79.1% AAPL", () => {
    const est = e();
    const mv = minVariance(est.mu, est.cov, 1, rf);
    expectWeights(mv, [0.8327048746, 0, 0, 0, 0.1672951254, 0]);
    expect(mv.vol).toBeCloseTo(0.1450140837, 9);
    const ms = maxSharpe(est.mu, est.cov, rf, 1);
    expectWeights(ms, [0, 0.2094661089, 0, 0, 0.7905338911, 0]);
    expect(ms!.sharpe).toBeCloseTo(0.8008357785, 9);
  });

  test("≤40% cap: min variance 40/14.3/0/5.7/40/0; max Sharpe 40% SPY, 20% XLK, 40% AAPL", () => {
    const est = e();
    expectWeights(minVariance(est.mu, est.cov, 0.4, rf), [0.4, 0.1432220405, 0, 0.0567779595, 0.4, 0]);
    const ms = maxSharpe(est.mu, est.cov, rf, 0.4);
    expectWeights(ms, [0.4, 0.2, 0, 0, 0.4, 0]);
    expect(ms!.sharpe).toBeCloseTo(0.6742099529, 9);
  });

  test("the frontier point halfway to AAPL's return", () => {
    const est = e();
    const f = frontier(est.mu, est.cov, 1, rf, 3);
    expect(f[1].ret).toBeCloseTo(0.1697141962, 9);
    expectWeights(f[1], [0.3923948468, 0.0481169156, 0, 0, 0.5594882376, 0]);
    expect(f[1].vol).toBeCloseTo(0.1764599685, 9);
  });

  test("optimality without the solver: no pairwise transfer lowers variance or raises Sharpe", () => {
    const est = e();
    const variance = (w: number[]) => portfolioStats(w, est.mu, est.cov).vol;
    const sharpe = (w: number[]) => portfolioStats(w, est.mu, est.cov, rf).sharpe;
    for (const cap of [1, 0.4]) {
      noImprovingTransfer(minVariance(est.mu, est.cov, cap).w, cap, variance, (a, b) => a < b - 1e-15);
      noImprovingTransfer(maxSharpe(est.mu, est.cov, rf, cap)!.w, cap, sharpe, (a, b) => a > b + 1e-12);
    }
  });
});

describe("the four 3-year series, all 754 returns", () => {
  test("no cap: SPY alone is both min variance and max Sharpe", () => {
    const est = estimate(data.series, LONG, 0);
    expect([est.n, est.from]).toEqual([754, "2023-12-04"]);
    expectWeights(minVariance(est.mu, est.cov, 1, rf), [1, 0, 0, 0]);
    const ms = maxSharpe(est.mu, est.cov, rf, 1);
    expectWeights(ms, [1, 0, 0, 0]);
    expect(ms!.sharpe).toBeCloseTo(0.8733823674, 9);
    const f = frontier(est.mu, est.cov, 1, rf, 3);
    expectWeights(f[1], [0.5, 0, 0.5, 0]);
  });

  test("≤40% cap: max Sharpe 40/40/15.5/4.5", () => {
    const est = estimate(data.series, LONG, 0);
    expectWeights(minVariance(est.mu, est.cov, 0.4, rf), [0.4, 0.4, 0, 0.2]);
    const ms = maxSharpe(est.mu, est.cov, rf, 0.4);
    expectWeights(ms, [0.4, 0.4, 0.1551492493, 0.0448507507]);
    expect(ms!.sharpe).toBeCloseTo(0.7447156069, 9);
  });
});

describe("two assets against the closed form", () => {
  test("XLK/BTCUSD: min variance (σ₂² − σ₁₂)/(σ₁² + σ₂² − 2σ₁₂) = 87.40% XLK; tangency 97.49% XLK", () => {
    const est = estimate(data.series, ["XLK", "BTCUSD"], 0);
    const w1 = twoAssetMinVarianceWeight(est.cov);
    expect(w1).toBeCloseTo(0.8739646606, 9);
    expect(minVariance(est.mu, est.cov).w[0]).toBeCloseTo(w1, 12);
    const [[s11, s12], [, s22]] = est.cov;
    const [e1, e2] = [est.mu[0] - rf, est.mu[1] - rf];
    const z1 = s22 * e1 - s12 * e2;
    const z2 = s11 * e2 - s12 * e1;
    expect(maxSharpe(est.mu, est.cov, rf)!.w[0]).toBeCloseTo(z1 / (z1 + z2), 12);
    expect(z1 / (z1 + z2)).toBeCloseTo(0.9748910303, 9);
  });

  test("AAPL/NVDA (288 returns): min variance 84.51% AAPL; max Sharpe is AAPL alone (tangency weight 1.22 clipped)", () => {
    const est = estimate(data.series, ["AAPL", "NVDA"], 0);
    expect(est.n).toBe(288);
    expect(minVariance(est.mu, est.cov).w[0]).toBeCloseTo(0.845124976, 9);
    expectWeights(maxSharpe(est.mu, est.cov, rf), [1, 0]);
  });
});
