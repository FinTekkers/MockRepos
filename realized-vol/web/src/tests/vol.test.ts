// The realized-vol maths on small cases worked by hand.
import { describe, expect, test } from "vitest";
import {
  computeVol,
  ewmaVol,
  logReturns,
  periodsPerYear,
  quantile,
  rollingVol,
  sampleStdev,
  volCone,
  type DatedValue,
} from "$lib/vol/vol";
import { coneSpec, rollingSpec } from "$lib/vol/charts";
import type { Close } from "$lib/vol/types";

const day = (i: number) => `2026-01-${String(i + 1).padStart(2, "0")}`;
const rets = (xs: number[]): DatedValue[] => xs.map((value, i) => ({ date: day(i), value }));
/** Closes whose log returns are exactly `xs`. */
function closesFor(xs: number[], start = 100): Close[] {
  const out: Close[] = [{ date: "2025-12-31", close: start }];
  xs.forEach((x, i) => out.push({ date: day(i), close: out[i].close * Math.exp(x) }));
  return out;
}

describe("returns and stdev", () => {
  test("log returns, dated by the later close", () => {
    const r = logReturns([
      { date: "a", close: 100 },
      { date: "b", close: 110 },
      { date: "c", close: 99 },
    ]);
    expect(r.map((d) => d.date)).toEqual(["b", "c"]);
    expect(r[0].value).toBeCloseTo(Math.log(1.1), 15);
    expect(r[1].value).toBeCloseTo(Math.log(0.9), 15);
  });

  test("a non-positive close is rejected", () => {
    expect(() => logReturns([{ date: "a", close: 1 }, { date: "b", close: 0 }])).toThrow(/non-positive/);
  });

  test("sample stdev (n − 1) of 2, 4, 4, 4, 5, 5, 7, 9 is √(32/7)", () => {
    expect(sampleStdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 14);
    expect(sampleStdev([1, 2, 3, 4], 1, 3)).toBeCloseTo(Math.SQRT1_2, 14);
    expect(sampleStdev([1])).toBeNaN();
  });

  test("annualisation: 365 for BTCUSD, 252 for the ETFs", () => {
    expect(["SPY", "XLK", "TQQQ", "BTCUSD"].map(periodsPerYear)).toEqual([252, 252, 252, 365]);
  });
});

describe("rolling volatility", () => {
  test("±1% alternating returns: stdev over 4 is √(4/3)%, × √252", () => {
    const r = rets([0.01, -0.01, 0.01, -0.01, 0.01, -0.01]);
    const v = rollingVol(r, 4, 252);
    expect(v).toHaveLength(3);
    expect(v[0].date).toBe(day(3));
    for (const p of v) expect(p.value).toBeCloseTo(0.01 * Math.sqrt(4 / 3) * Math.sqrt(252), 14);
  });

  test("constant returns have zero volatility (the drift is subtracted)", () => {
    expect(rollingVol(rets([0.02, 0.02, 0.02, 0.02]), 3, 252).map((d) => d.value)).toEqual([0, 0]);
  });

  test("each point uses exactly its own window", () => {
    const xs = [0.01, 0.03, -0.02, 0.05, 0, -0.04];
    const v = rollingVol(rets(xs), 3, 1);
    expect(v.map((d) => d.value)).toEqual([0, 1, 2, 3].map((i) => sampleStdev(xs.slice(i, i + 3))));
  });

  test("bad windows throw", () => {
    expect(() => rollingVol(rets([0.1, 0.2]), 1, 252)).toThrow(/window/);
    expect(() => rollingVol(rets([0.1, 0.2]), 2.5, 252)).toThrow(/window/);
  });
});

describe("EWMA", () => {
  test("seed, then v = λv + (1 − λ)r² by hand (λ 0.94, seed 2)", () => {
    const r = rets([0.01, 0.03, 0.02, -0.05]);
    const e = ewmaVol(r, 1, 0.94, 2);
    const v0 = (0.01 ** 2 + 0.03 ** 2) / 2; // 0.0005
    const v1 = 0.94 * v0 + 0.06 * 0.02 ** 2; // 0.000494
    const v2 = 0.94 * v1 + 0.06 * 0.05 ** 2; // 0.00061436
    expect(e.map((d) => d.date)).toEqual([day(1), day(2), day(3)]);
    expect(e.map((d) => d.value ** 2)).toEqual([v0, v1, v2].map((x) => expect.closeTo(x, 15)));
    expect(v2).toBeCloseTo(0.00061436, 12);
  });

  test("annualised by √P; a constant |r| stays at |r|·√P", () => {
    const e = ewmaVol(rets(Array.from({ length: 30 }, (_, i) => (i % 2 ? 0.01 : -0.01))), 252);
    for (const p of e) expect(p.value).toBeCloseTo(0.01 * Math.sqrt(252), 14);
    expect(e).toHaveLength(11);
  });

  test("a shock lifts EWMA at once and decays by λ per day afterwards", () => {
    const xs = [...Array(20).fill(0.01), 0.1, ...Array(5).fill(0)];
    const e = ewmaVol(rets(xs), 1);
    const v = e.map((d) => d.value ** 2);
    expect(v[1]).toBeCloseTo(0.94 * 1e-4 + 0.06 * 0.01, 15);
    for (let i = 2; i < v.length; i++) expect(v[i] / v[i - 1]).toBeCloseTo(0.94, 12);
  });

  test("too few returns gives no points; λ outside (0, 1) throws", () => {
    expect(ewmaVol(rets([0.01]), 252)).toEqual([]);
    expect(() => ewmaVol(rets([0.01]), 252, 1)).toThrow(/lambda/);
  });
});

describe("quantiles and the cone", () => {
  test("type-7 quantiles (numpy default) on 1..5 and 1..4", () => {
    expect([0, 0.25, 0.5, 0.75, 1].map((p) => quantile([1, 2, 3, 4, 5], p))).toEqual([1, 2, 3, 4, 5]);
    expect([0.25, 0.5, 0.75].map((p) => quantile([1, 2, 3, 4], p))).toEqual([1.75, 2.5, 3.25]);
    expect(quantile([], 0.5)).toBeNaN();
  });

  test("cone rows: count, min ≤ q25 ≤ median ≤ q75 ≤ max, latest = last rolling value", () => {
    const xs = Array.from({ length: 40 }, (_, i) => Math.sin(i * 1.7) * 0.02);
    const cone = volCone(rets(xs), [5, 10, 50], 252);
    expect(cone.map((c) => [c.window, c.count])).toEqual([
      [5, 36],
      [10, 31],
    ]);
    for (const c of cone) {
      expect(c.min).toBeLessThanOrEqual(c.q25);
      expect(c.q25).toBeLessThanOrEqual(c.median);
      expect(c.median).toBeLessThanOrEqual(c.q75);
      expect(c.q75).toBeLessThanOrEqual(c.max);
      const roll = rollingVol(rets(xs), c.window, 252);
      expect(c.latest).toBe(roll[roll.length - 1].value);
    }
  });
});

describe("computeVol and the chart specs", () => {
  test("too short a history is an error, not a crash", () => {
    const r = computeVol("SPY", closesFor([0.01, 0.02]));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/too few/) });
  });

  test("view: windows, EWMA and cone over synthetic closes", () => {
    const xs = Array.from({ length: 300 }, (_, i) => Math.cos(i) * 0.01);
    const r = computeVol("BTCUSD", closesFor(xs));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const v = r.view;
    expect(v.periodsPerYear).toBe(365);
    expect(v.returns).toBe(300);
    expect(v.rolling.map((w) => [w.window, w.series.length])).toEqual([
      [20, 281],
      [60, 241],
      [120, 181],
    ]);
    expect(v.ewma).toHaveLength(281);
    expect(v.cone.map((c) => c.window)).toEqual([10, 20, 60, 120, 250]);
    expect(v.rolling[0].series[0].value).toBeCloseTo(sampleStdev(xs.slice(0, 20)) * Math.sqrt(365), 12);
  });

  test("rollingSpec: one line per window plus EWMA; coneSpec: six labelled lines with filled bands", () => {
    const xs = Array.from({ length: 300 }, (_, i) => Math.cos(i) * 0.01);
    const r = computeVol("SPY", closesFor(xs));
    if (!r.ok) throw new Error(r.error);
    const rs = rollingSpec(r.view.rolling, r.view.ewma, 0.94);
    expect(rs.data.map((d) => d.name)).toEqual(["20-day", "60-day", "120-day", "EWMA λ 0.94"]);
    const cs = coneSpec(r.view.cone);
    expect(cs.data.map((d) => d.name)).toEqual(["Min", "Max", "25th pct", "75th pct", "Median", "Latest"]);
    expect(cs.data.filter((d) => d.fill === "tonexty")).toHaveLength(2);
    expect((cs.data[0] as { x: string[] }).x).toEqual(["10", "20", "60", "120", "250"]);
  });
});
