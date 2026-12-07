/**
 * $lib/var/risk on small inputs worked out by hand (or with Python's
 * statistics module, noted where used).
 */
import { describe, expect, test } from "vitest";
import {
  alignCloses,
  backtest,
  baselZone,
  computeRisk,
  covariance,
  covarianceMatrix,
  historicalRisk,
  mean,
  normInv,
  normPdf,
  parametricRisk,
  portfolioPnl,
  positions,
  scaleToHorizon,
  simpleReturns,
  stdev,
  tailCount,
} from "$lib/var/risk";

const closes = (pairs: [string, number][]) => pairs.map(([date, close]) => ({ date, close }));

describe("alignment and returns", () => {
  test("alignCloses keeps only the dates every series has (BTC's weekend drops out)", () => {
    const a = alignCloses([
      { ticker: "SPY", closes: closes([["2026-12-04", 100], ["2026-12-07", 101]]) },
      { ticker: "BTCUSD", closes: closes([["2026-12-04", 50], ["2026-12-05", 51], ["2026-12-06", 52], ["2026-12-07", 55]]) },
    ]);
    expect(a.dates).toEqual(["2026-12-04", "2026-12-07"]);
    expect(a.prices).toEqual({ SPY: [100, 101], BTCUSD: [50, 55] });
    expect(alignCloses([])).toEqual({ dates: [], prices: {} });
  });

  test("simpleReturns", () => {
    const r = simpleReturns([100, 110, 99]);
    expect(r[0]).toBeCloseTo(0.1, 15);
    expect(r[1]).toBeCloseTo(-0.1, 15);
    expect(simpleReturns([5])).toEqual([]);
  });

  test("mean, sample covariance and standard deviation", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(Number.isNaN(mean([]))).toBe(true);
    // Deviations (−1.5, −0.5, 0.5, 1.5)·(−3.25, −1.25, 0.75, 3.75) = 11.5; ÷ 3.
    expect(covariance([1, 2, 3, 4], [2, 4, 6, 9])).toBeCloseTo(11.5 / 3, 12);
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 12);
    expect(Number.isNaN(covariance([1], [1]))).toBe(true);
    expect(covarianceMatrix([[1, 2, 3], [3, 2, 1]])).toEqual([[1, -1], [-1, 1]]);
  });

  test("positions value each holding at the last common close", () => {
    const a = { dates: ["d1", "d2"], prices: { A: [10, 20], B: [5, 10] } };
    const book = positions([{ ticker: "A", quantity: 3 }, { ticker: "B", quantity: 4 }], a);
    expect(book.map((p) => [p.value, p.weight])).toEqual([[60, 0.6], [40, 0.4]]);
  });

  test("portfolioPnl applies today's values to each day's returns", () => {
    const a = { dates: ["d1", "d2", "d3"], prices: { A: [100, 110, 99], B: [50, 50, 55] } };
    const book = positions([{ ticker: "A", quantity: 1 }, { ticker: "B", quantity: 2 }], a);
    // Values: A 99, B 110. Day 2: 99·0.1 + 110·0 = 9.9; day 3: 99·(−0.1) + 110·0.1 = 1.1.
    const { dates, pnl } = portfolioPnl(a, book);
    expect(dates).toEqual(["d2", "d3"]);
    expect(pnl[0]).toBeCloseTo(9.9, 12);
    expect(pnl[1]).toBeCloseTo(1.1, 12);
  });
});

describe("normal distribution", () => {
  test("normInv matches the standard quantiles", () => {
    expect(normInv(0.5)).toBeCloseTo(0, 12);
    expect(normInv(0.95)).toBeCloseTo(1.6448536269514722, 8);
    expect(normInv(0.99)).toBeCloseTo(2.3263478740408408, 8);
    expect(normInv(0.01)).toBeCloseTo(-2.3263478740408408, 8);
    expect(normInv(0.001)).toBeCloseTo(-3.090232306167813, 8);
    expect(() => normInv(1)).toThrow(RangeError);
    expect(() => normInv(0)).toThrow(RangeError);
  });

  test("normPdf", () => {
    expect(normPdf(0)).toBeCloseTo(0.3989422804014327, 15);
    expect(normPdf(1.96)).toBeCloseTo(normPdf(-1.96), 15);
  });
});

describe("historical VaR and ES", () => {
  test("tailCount = ceil(n·(1 − c)), at least 1, with no float overshoot", () => {
    expect(tailCount(750, 0.95)).toBe(38);
    expect(tailCount(754, 0.99)).toBe(8);
    expect(tailCount(250, 0.99)).toBe(3);
    expect(tailCount(100, 0.99)).toBe(1);
    expect(tailCount(100, 0.95)).toBe(5);
    expect(tailCount(10, 0.99)).toBe(1);
  });

  test("P&L −50 … 49: VaR is the k-th worst, ES the mean of the k worst", () => {
    const pnl = Array.from({ length: 100 }, (_, i) => 49 - i);
    expect(historicalRisk(pnl, 0.95)).toEqual({ var: 46, es: 48, tail: 5, n: 100 });
    expect(historicalRisk(pnl, 0.99)).toEqual({ var: 50, es: 50, tail: 1, n: 100 });
  });

  test("order of the input does not matter, and an empty input throws", () => {
    expect(historicalRisk([3, -7, 1, -2], 0.5)).toEqual({ var: 2, es: 4.5, tail: 2, n: 4 });
    expect(() => historicalRisk([], 0.95)).toThrow();
  });
});

describe("parametric VaR and ES", () => {
  test("one asset, zero mean (hand + Python statistics)", () => {
    // σ = 100 · stdev(±1%, ±2%) = 1.8257418583505536.
    const r = parametricRisk([100], [[0.01, -0.01, 0.02, -0.02]], 0.95);
    expect(r.mu).toBeCloseTo(0, 15);
    expect(r.sigma).toBeCloseTo(1.8257418583505536, 12);
    expect(r.var).toBeCloseTo(3.003078117585028, 7);
    expect(r.es).toBeCloseTo(3.765981114422104, 7);
  });

  test("the mean reduces the loss: VaR = zσ − μ (Python statistics)", () => {
    const r = parametricRisk([100], [[0.01, 0.03, -0.02, 0.02]], 0.99);
    expect(r.mu).toBeCloseTo(1, 12);
    expect(r.var).toBeCloseTo(4.025485781983693, 7);
    expect(r.es).toBeCloseTo(4.757520755923483, 7);
  });

  test("a perfect hedge has no variance", () => {
    const r = [0.01, -0.02, 0.03];
    const p = parametricRisk([100, 100], [r, r.map((x) => -x)], 0.99);
    expect(p.sigma).toBeCloseTo(0, 12);
    expect(p.var).toBeCloseTo(0, 12);
  });

  test("σ from vᵀΣv equals the stdev of the portfolio P&L", () => {
    const a = [0.01, -0.02, 0.015, 0.003, -0.007];
    const b = [0.02, -0.01, -0.005, 0.01, 0.0];
    const v = [300, 200];
    const pnl = a.map((x, i) => v[0] * x + v[1] * b[i]);
    expect(parametricRisk(v, [a, b], 0.95).sigma).toBeCloseTo(stdev(pnl), 10);
  });

  test("square-root-of-time scaling", () => {
    expect(scaleToHorizon(100, 10)).toBeCloseTo(316.22776601683796, 10);
    expect(scaleToHorizon(100, 1)).toBe(100);
  });
});

describe("backtest", () => {
  test("rolling window: a loss bigger than the prior window's VaR is an exception", () => {
    // Window 4 at 75%: k = 1, so VaR = −(worst of the previous 4).
    const pnl = [-1, -2, -3, -4, -5, 1, -6];
    const dates = pnl.map((_, i) => `d${i}`);
    const bt = backtest(dates, pnl, 0.75, 4);
    expect(bt.tested).toBe(3);
    expect(bt.path.map((d) => d.var)).toEqual([4, 5, 5]);
    expect(bt.exceptions).toEqual([
      { date: "d4", pnl: -5, var: 4 },
      { date: "d6", pnl: -6, var: 5 },
    ]);
    expect(bt.expected).toBeCloseTo(0.75, 12);
  });

  test("Basel traffic light", () => {
    expect([0, 4, 5, 9, 10, 20].map(baselZone)).toEqual(["green", "green", "yellow", "yellow", "red", "red"]);
  });
});

describe("computeRisk errors", () => {
  const series = [{ ticker: "A", closes: closes([["d1", 1], ["d2", 2], ["d3", 3]]) }];
  test("no holdings, missing closes, too few dates", () => {
    expect(computeRisk({ series, holdings: [{ ticker: "A", quantity: 0 }], lookback: 0 })).toEqual({
      ok: false,
      error: "The portfolio has no holdings.",
    });
    expect(computeRisk({ series, holdings: [{ ticker: "B", quantity: 1 }], lookback: 0 })).toEqual({
      ok: false,
      error: "No closes for B.",
    });
    const short = [{ ticker: "A", closes: closes([["d1", 1], ["d2", 2]]) }];
    expect(computeRisk({ series: short, holdings: [{ ticker: "A", quantity: 1 }], lookback: 0 }).ok).toBe(false);
  });

  test("a short history gives no Basel zone but still a VaR", () => {
    const r = computeRisk({ series, holdings: [{ ticker: "A", quantity: 1 }], lookback: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r.view.basel).toBeNull();
    expect(r.view.rows[0].historical.n).toBe(2);
    expect(r.view.backtests[0].tested).toBe(0);
  });
});

describe("chart specs", () => {
  test("histogram marks each historical VaR at −VaR; backtest marks the 99% exceptions", async () => {
    const { histogramSpec, backtestSpec } = await import("$lib/var/charts");
    const pnl = Array.from({ length: 100 }, (_, i) => 49 - i);
    const r = computeRisk({
      series: [{ ticker: "A", closes: pnl.map((_, i) => ({ date: `d${String(i).padStart(3, "0")}`, close: 100 + i })) }],
      holdings: [{ ticker: "A", quantity: 1 }],
      lookback: 0,
      backtestWindow: 20,
    });
    if (!r.ok) throw new Error(r.error);
    const h = histogramSpec(r.view.pnl, r.view.rows);
    expect((h.layout.shapes as { x0: number }[]).map((s) => s.x0)).toEqual(r.view.rows.map((row) => -row.historical.var));
    const b = backtestSpec(r.view.backtests);
    expect(b.data.map((d) => d.name)).toEqual(["Daily P&L", "−95% VaR", "−99% VaR", "99% exceptions"]);
    expect((b.data[3].x as string[]).length).toBe(r.view.backtests[1].exceptions.length);
  });

  test("a blank (null) quantity counts as no holding", () => {
    const series = [
      { ticker: "A", closes: closes([["d1", 1], ["d2", 2], ["d3", 3]]) },
      { ticker: "B", closes: closes([["d1", 1], ["d2", 2], ["d3", 3]]) },
    ];
    const r = computeRisk({ series, holdings: [{ ticker: "A", quantity: 1 }, { ticker: "B", quantity: null as unknown as number }], lookback: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r.view.book.map((p) => p.ticker)).toEqual(["A"]);
  });
});
