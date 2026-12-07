/**
 * $lib/corr/correlation and the chart specs on small inputs worked out by
 * hand.
 */
import { describe, expect, test } from "vitest";
import { alignCloses, correlationMatrix, logReturns, pearson, rankedPairs, rollingCorrelation } from "$lib/corr/correlation";
import { DIVERGING, cellInk, cellText, heatmapSpec, rollingSpec } from "$lib/corr/charts";
import { corr } from "$lib/corr/format";

const closes = (prices: number[], start = 1) =>
  prices.map((close, i) => ({ date: `2026-01-${String(start + i).padStart(2, "0")}`, close }));

describe("alignment and log returns", () => {
  test("alignCloses keeps only shared dates (a weekend BTC close drops out)", () => {
    const a = alignCloses([
      { ticker: "SPY", closes: [{ date: "2026-12-04", close: 1 }, { date: "2026-12-07", close: 2 }] },
      { ticker: "BTCUSD", closes: [{ date: "2026-12-04", close: 5 }, { date: "2026-12-05", close: 6 }, { date: "2026-12-07", close: 7 }] },
    ]);
    expect(a).toEqual({ dates: ["2026-12-04", "2026-12-07"], prices: { SPY: [1, 2], BTCUSD: [5, 7] } });
    expect(alignCloses([])).toEqual({ dates: [], prices: {} });
  });

  test("logReturns = ln(P_t / P_t−1)", () => {
    const r = logReturns([100, 110, 99]);
    expect(r[0]).toBeCloseTo(Math.log(1.1), 15);
    expect(r[1]).toBeCloseTo(Math.log(0.9), 15);
    expect(logReturns([1])).toEqual([]);
  });
});

describe("pearson", () => {
  test("perfect, inverse and hand-worked cases", () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 15);
    expect(pearson([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 15);
    // dx (−1, 0, 1), dy (−1, 1, 0): 1 / √(2·2) = 0.5.
    expect(pearson([1, 2, 3], [1, 3, 2])).toBeCloseTo(0.5, 15);
    // Sxy 11.5, Sxx 5, Syy 26.75.
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 9])).toBeCloseTo(11.5 / Math.sqrt(5 * 26.75), 14);
  });

  test("scale and shift do not change it; it is symmetric", () => {
    const x = [0.01, -0.02, 0.005, 0.03, -0.01];
    const y = [0.02, -0.01, 0.0, 0.01, -0.03];
    expect(pearson(x.map((v) => 3 * v + 7), y)).toBeCloseTo(pearson(x, y), 14);
    expect(pearson(y, x)).toBe(pearson(x, y));
  });

  test("flat, too short or mismatched: NaN", () => {
    expect(Number.isNaN(pearson([1, 1, 1], [1, 2, 3]))).toBe(true);
    expect(Number.isNaN(pearson([1], [1]))).toBe(true);
    expect(Number.isNaN(pearson([1, 2], [1, 2, 3]))).toBe(true);
  });
});

describe("correlationMatrix", () => {
  const series = [
    { ticker: "A", closes: closes([100, 101, 103, 102, 105, 104]) },
    { ticker: "B", closes: closes([50, 50.5, 51.5, 51, 52.5, 52]) },
    { ticker: "C", closes: closes([20, 19.8, 19.4, 19.6, 19.0, 19.2]) },
    { ticker: "D", closes: closes([10, 11, 12], 4) },
  ];

  test("symmetric with 1 on the diagonal; uses the last `window` returns", () => {
    const m = correlationMatrix(series, ["A", "B", "C"], 0);
    expect([m.n, m.from, m.to]).toEqual([5, "2026-01-02", "2026-01-06"]);
    for (let i = 0; i < 3; i++) {
      expect(m.matrix[i][i]).toBe(1);
      for (let j = 0; j < 3; j++) expect(m.matrix[i][j]).toBe(m.matrix[j][i]);
    }
    expect(m.matrix[0][2]).toBeLessThan(-0.9);
    const w = correlationMatrix(series, ["A", "B"], 3);
    expect([w.n, w.from]).toEqual([3, "2026-01-04"]);
    const ra = logReturns([103, 102, 105, 104]);
    const rb = logReturns([51.5, 51, 52.5, 52]);
    expect(w.matrix[0][1]).toBeCloseTo(pearson(ra, rb), 15);
  });

  test("a short series shortens the window for every pair", () => {
    const m = correlationMatrix(series, ["A", "D"], 0);
    expect([m.n, m.from, m.to]).toEqual([2, "2026-01-05", "2026-01-06"]);
    expect(correlationMatrix(series, ["A", "B"], 1000).n).toBe(5);
  });

  test("an unknown ticker gives no returns and no values", () => {
    const m = correlationMatrix(series, ["A", "ZZZ"], 0);
    expect(m.n).toBe(0);
    expect(Number.isNaN(m.matrix[0][0])).toBe(true);
    expect(m.from).toBeNull();
  });

  test("rankedPairs: most to least correlated, no value last", () => {
    const m = {
      tickers: ["A", "B", "C", "D"],
      matrix: [
        [1, 0.2, -0.5, NaN],
        [0.2, 1, 0.9, NaN],
        [-0.5, 0.9, 1, NaN],
        [NaN, NaN, NaN, NaN],
      ],
      n: 10,
      from: null,
      to: null,
    };
    const pairs = rankedPairs(m).map((p) => `${p.a}/${p.b}`);
    expect(pairs.slice(0, 3)).toEqual(["B/C", "A/B", "A/C"]);
    expect(pairs.slice(3).sort()).toEqual(["A/D", "B/D", "C/D"]);
  });
});

describe("rollingCorrelation", () => {
  test("one value per trailing window, dated at its last return", () => {
    const a = closes([100, 101, 103, 102, 105, 104]);
    const b = closes([50, 50.5, 51.5, 51, 52.5, 52]);
    const r = rollingCorrelation(a, b, 3);
    expect(r.dates).toEqual(["2026-01-04", "2026-01-05", "2026-01-06"]);
    const ra = logReturns(a.map((c) => c.close));
    const rb = logReturns(b.map((c) => c.close));
    expect(r.values[0]).toBeCloseTo(pearson(ra.slice(0, 3), rb.slice(0, 3)), 15);
    expect(r.values[2]).toBeCloseTo(pearson(ra.slice(2, 5), rb.slice(2, 5)), 15);
  });

  test("fewer returns than the window: no values", () => {
    expect(rollingCorrelation(closes([1, 2, 3]), closes([3, 2, 1]), 60)).toEqual({ dates: [], values: [], window: 60 });
  });
});

describe("chart specs and format", () => {
  const m = { tickers: ["A", "B"], matrix: [[1, -0.25], [-0.25, 1]], n: 10, from: "x", to: "y" };

  test("heatmap: fixed [−1, 1] diverging scale, first ticker on top, every cell labelled", () => {
    const s = heatmapSpec(m);
    const trace = s.data[0] as { zmin: number; zmax: number; y: string[]; z: number[][]; colorscale: unknown };
    expect([trace.zmin, trace.zmax]).toEqual([-1, 1]);
    expect(trace.colorscale).toBe(DIVERGING);
    expect(DIVERGING[2]).toEqual([0.5, "#f0efec"]);
    expect(trace.y).toEqual(["B", "A"]);
    expect(trace.z).toEqual([[-0.25, 1], [1, -0.25]]);
    expect((s.layout.annotations as { text: string }[]).map((a) => a.text)).toEqual(["-0.25", "1.00", "1.00", "-0.25"]);
  });

  test("cell text and ink; rolling reference line only when finite", () => {
    expect([cellText(NaN), cellText(0.456)]).toEqual(["—", "0.46"]);
    expect([cellInk(0.9), cellInk(-0.8), cellInk(0.2)]).toEqual(["#ffffff", "#ffffff", "#0d1b2a"]);
    const r = { dates: ["d"], values: [0.3], window: 60 };
    expect((rollingSpec(r, "A/B", 0.4).layout.shapes as unknown[]).length).toBe(1);
    expect((rollingSpec(r, "A/B", NaN).layout.shapes as unknown[]).length).toBe(0);
    expect([corr(-0.5), corr(undefined), corr(0.125)]).toEqual(["−0.50", "—", "0.13"]);
  });
});
