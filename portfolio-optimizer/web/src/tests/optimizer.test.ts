/**
 * The starter logic on small cases worked by hand or in closed form: the
 * estimates, the capped-simplex projection, the solver against the
 * two-asset and diagonal-covariance formulas, caps, the frontier and the
 * chart spec. Recorded-data figures are in page-load.test.ts.
 */
import { describe, expect, test } from "vitest";
import {
  alignCloses,
  capsFor,
  estimate,
  forTarget,
  frontier,
  maxReturn,
  maxSharpe,
  minVariance,
  polish,
  portfolioStats,
  projectCappedSimplex,
  simpleReturns,
  solve,
  solveLinear,
  sofrToAnnual,
  twoAssetMinVarianceWeight,
} from "$lib/opt/optimizer";
import { frontierSpec } from "$lib/opt/charts";
import { pct, ratio } from "$lib/opt/format";

const sum = (w: number[]) => w.reduce((a, b) => a + b, 0);
const closes = (ps: number[], start = 1) => ps.map((close, i) => ({ date: `2026-01-${String(start + i).padStart(2, "0")}`, close }));

// σ₁ = 20%, σ₂ = 30%, ρ = 0.25: σ₁₂ = 0.015.
const COV2 = [
  [0.04, 0.015],
  [0.015, 0.09],
];
const MU2 = [0.08, 0.12];

describe("inputs", () => {
  test("alignCloses keeps only shared dates; simpleReturns is P_t/P_{t−1} − 1", () => {
    const a = alignCloses([
      { ticker: "A", closes: closes([100, 110, 99]) },
      { ticker: "B", closes: [...closes([50], 1), ...closes([55], 3)] },
    ]);
    expect(a.dates).toEqual(["2026-01-01", "2026-01-03"]);
    expect(a.prices).toEqual({ A: [100, 99], B: [50, 55] });
    expect(simpleReturns([100, 110, 99])).toEqual([0.10000000000000009, -0.09999999999999998]);
  });

  test("estimate: ×252 mean and the n − 1 sample covariance, worked by hand", () => {
    // A returns +10%, −10%, +10%; B returns 0%, +10%, 0%.
    const series = [
      { ticker: "A", closes: closes([100, 110, 99, 108.9]) },
      { ticker: "B", closes: closes([100, 100, 110, 110]) },
    ];
    const e = estimate(series, ["A", "B"], 0);
    expect([e.n, e.from, e.to]).toEqual([3, "2026-01-02", "2026-01-04"]);
    expect(e.mu[0]).toBeCloseTo((0.1 / 3) * 252, 12);
    expect(e.mu[1]).toBeCloseTo((0.1 / 3) * 252, 12);
    // var(A) = Σ(r − 1/30)² / 2 = (2·(1/15)² + (2/15)²)/2 = 1/75; cov = −1/150.
    expect(e.cov[0][0]).toBeCloseTo(252 / 75, 10);
    expect(e.cov[0][1]).toBeCloseTo(-252 / 150, 10);
    expect(e.cov[1][0]).toBe(e.cov[0][1]);
    expect(estimate(series, ["A", "B"], 2).n).toBe(2);
  });

  test("SOFR 3.91% (ACT/360) is 3.9643% ACT/365", () => {
    expect(sofrToAnnual(3.91)).toBeCloseTo(0.0396430556, 10);
  });

  test("caps: a number caps every asset; caps below 100% in total are refused", () => {
    expect(capsFor(3, 0.5)).toEqual([0.5, 0.5, 0.5]);
    expect(() => capsFor(3, 0.3)).toThrow(/less than 100%/);
    expect(() => capsFor(2, [0.5])).toThrow(/expected 2 caps/);
  });
});

describe("projectCappedSimplex", () => {
  test("points already feasible stay put; a shift by a constant does not matter", () => {
    expect(projectCappedSimplex([0.3, 0.7], [1, 1])).toEqual([0.3, 0.7]);
    expect(projectCappedSimplex([5.3, 5.7], [1, 1]).map((x) => +x.toFixed(12))).toEqual([0.3, 0.7]);
  });

  test("worked cases: corners, ties and caps", () => {
    expect(projectCappedSimplex([2, 0], [1, 1])).toEqual([1, 0]);
    expect(projectCappedSimplex([0, 0, 0], [1, 1, 1]).map((x) => +x.toFixed(12))).toEqual([1 / 3, 1 / 3, 1 / 3].map((x) => +x.toFixed(12)));
    expect(projectCappedSimplex([2, 0], [0.6, 1]).map((x) => +x.toFixed(12))).toEqual([0.6, 0.4]);
    expect(projectCappedSimplex([1, 1, -3], [0.4, 0.4, 0.4]).map((x) => +x.toFixed(12))).toEqual([0.4, 0.4, 0.2]);
  });

  test("it is the nearest feasible point: v − w is constant on the free weights", () => {
    const v = [0.9, -0.2, 0.45, 0.3];
    const w = projectCappedSimplex(v, [0.5, 0.5, 0.5, 0.5]);
    expect(sum(w)).toBeCloseTo(1, 14);
    const free = w.flatMap((x, i) => (x > 0 && x < 0.5 ? [v[i] - x] : []));
    expect(free.length).toBeGreaterThan(0);
    for (const d of free) expect(d).toBeCloseTo(free[0], 14);
  });
});

describe("solver", () => {
  test("solveLinear solves a 3×3 system and reports a singular one", () => {
    expect(solveLinear([[2, 1, 0], [1, 3, 1], [0, 1, 4]], [3, 5, 5])!.map((x) => +x.toFixed(12))).toEqual([1, 1, 1]);
    expect(solveLinear([[1, 2], [2, 4]], [1, 2])).toBeNull();
  });

  test("two assets: the minimum-variance weight matches the closed form (σ₂² − σ₁₂)/(σ₁² + σ₂² − 2σ₁₂)", () => {
    // (0.09 − 0.015) / (0.04 + 0.09 − 0.03) = 0.75.
    expect(twoAssetMinVarianceWeight(COV2)).toBeCloseTo(0.75, 15);
    const p = minVariance(MU2, COV2);
    expect(p.w[0]).toBeCloseTo(0.75, 12);
    expect(p.vol).toBeCloseTo(Math.sqrt(0.75 ** 2 * 0.04 + 0.25 ** 2 * 0.09 + 2 * 0.75 * 0.25 * 0.015), 12);
  });

  test("two assets, long-only: a negative closed-form weight is clipped to 0", () => {
    // σ₁₂ = 0.05 > σ₁² = 0.04: unconstrained w₁ = (0.09 − 0.05)/0.03 > 1.
    const cov = [
      [0.04, 0.05],
      [0.05, 0.09],
    ];
    expect(twoAssetMinVarianceWeight(cov)).toBe(1);
    expect(minVariance(MU2, cov).w).toEqual([1, 0]);
  });

  test("a weight cap binds: min variance with ≤60% puts 60% in the low-vol asset", () => {
    const p = minVariance(MU2, COV2, 0.6);
    expect(p.w.map((x) => +x.toFixed(12))).toEqual([0.6, 0.4]);
  });

  test("uncorrelated assets: min variance is inverse-variance, max Sharpe ∝ (μ − rf)/σ²", () => {
    const vars = [0.04, 0.09, 0.16];
    const cov = vars.map((v, i) => vars.map((_, j) => (i === j ? v : 0)));
    const mu = [0.06, 0.1, 0.15];
    const rf = 0.02;
    const inv = vars.map((v) => 1 / v);
    minVariance(mu, cov).w.forEach((w, i) => expect(w).toBeCloseTo(inv[i] / sum(inv), 10));
    const z = mu.map((m, i) => (m - rf) / vars[i]);
    maxSharpe(mu, cov, rf)!.w.forEach((w, i) => expect(w).toBeCloseTo(z[i] / sum(z), 12));
  });

  test("two assets: the tangency portfolio matches Σ⁻¹(μ − rf), normalised", () => {
    const rf = 0.03;
    const [e1, e2] = [MU2[0] - rf, MU2[1] - rf];
    const z1 = 0.09 * e1 - 0.015 * e2;
    const z2 = 0.04 * e2 - 0.015 * e1;
    const p = maxSharpe(MU2, COV2, rf)!;
    expect(p.w[0]).toBeCloseTo(z1 / (z1 + z2), 12);
    expect(p.sharpe).toBeCloseTo(portfolioStats(p.w, MU2, COV2, rf).sharpe, 15);
  });

  test("no asset beats the risk-free rate: no max-Sharpe portfolio", () => {
    expect(maxSharpe(MU2, COV2, 0.2)).toBeNull();
  });

  test("solve returns an exact KKT point, and polish rejects a wrong active set", () => {
    const s = solve(COV2, MU2, 0.5, [1, 1]);
    expect(s.exact).toBe(true);
    expect(polish(COV2, MU2, 0, [1, 1], [1, 0])).toBeNull();
  });
});

describe("frontier", () => {
  const cov = [
    [0.04, 0.006, 0.01],
    [0.006, 0.09, 0.02],
    [0.01, 0.02, 0.25],
  ];
  const mu = [0.05, 0.09, 0.16];

  test("max return fills the best assets up to their caps", () => {
    expect(maxReturn(mu, cov).w).toEqual([0, 0, 1]);
    expect(maxReturn(mu, cov, 0.4).w.map((x) => +x.toFixed(12))).toEqual([0.2, 0.4, 0.4]);
  });

  test("forTarget hits its target return", () => {
    const p = forTarget(mu, cov, 0.1);
    expect(p.ret).toBeCloseTo(0.1, 9);
    expect(sum(p.w)).toBeCloseTo(1, 12);
  });

  test("evenly spaced in return from min variance to max return, volatility rising", () => {
    const f = frontier(mu, cov, 1, 0.02, 12);
    expect(f).toHaveLength(12);
    expect(f[0].w).toEqual(minVariance(mu, cov).w);
    expect(f[11].w).toEqual([0, 0, 1]);
    const step = (f[11].ret - f[0].ret) / 11;
    f.forEach((p, i) => expect(p.ret).toBeCloseTo(f[0].ret + i * step, 9));
    for (let i = 1; i < f.length; i++) expect(f[i].vol).toBeGreaterThan(f[i - 1].vol);
    // The max-Sharpe portfolio beats or ties every frontier point.
    const ms = maxSharpe(mu, cov, 0.02)!;
    for (const p of f) expect(ms.sharpe).toBeGreaterThanOrEqual(p.sharpe - 1e-12);
  });

  test("the chart spec: frontier line, labelled assets, CML from rf, markers", () => {
    const f = frontier(mu, cov, 1, 0.02, 5);
    const ms = maxSharpe(mu, cov, 0.02)!;
    const spec = frontierSpec({
      frontier: f,
      assets: ["A", "B", "C"].map((ticker, i) => ({ ticker, ret: mu[i], vol: Math.sqrt(cov[i][i]) })),
      minVar: f[0],
      maxSharpe: ms,
      selected: ms,
      rf: 0.02,
    });
    expect(spec.data.map((d) => d.name)).toEqual(["Efficient frontier", "Assets", "Capital market line", "Min variance", "Max Sharpe", "Selected"]);
    expect((spec.data[1] as any).text).toEqual(["A", "B", "C"]);
    expect((spec.data[1] as any).x[0]).toBeCloseTo(20, 12);
    const cml = spec.data[2] as any;
    expect(cml.y[0]).toBeCloseTo(2, 12);
    // The CML passes through the tangency portfolio.
    const slope = (cml.y[1] - cml.y[0]) / (cml.x[1] - cml.x[0]);
    expect(2 + slope * ms.vol * 100).toBeCloseTo(ms.ret * 100, 9);
  });

  test("display helpers", () => {
    expect(pct(-0.0123, 2)).toBe("−1.23%");
    expect(pct(NaN)).toBe("—");
    expect(ratio(0.8008)).toBe("0.80");
  });
});
