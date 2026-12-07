/**
 * The starter logic on small cases worked by hand.
 *
 * Fund F holds A 50 %, B 30 %, C 20 %. The account holds 10 F at 100
 * (1,000), 5 A at 20 (100) and 2 D at 50 (100): 1,200 in all.
 *   A = 100 direct + 1,000 × 0.5 = 600   (0.5)
 *   B = 1,000 × 0.3 = 300                (0.25)
 *   C = 1,000 × 0.2 = 200                (1/6)
 *   D = 100 direct                       (1/12)
 * Overlap with F = min(.5,.5) + min(.25,.3) + min(1/6,.2) + 0 = 11/12.
 */
import { describe, expect, test } from "vitest";
import {
  UNALLOCATED,
  concentration,
  lookThrough,
  overlapWithFund,
  sectorBreakdown,
  securityInfo,
  valuePositions,
  weightChanges,
} from "$lib/lookthrough/lookthrough";
import type { Holding, Snapshot } from "$lib/lookthrough/types";
import { bp, pct, usd } from "$lib/lookthrough/format";

const h = (ticker: string, weight: number, sector = "S1", shares = 100): Holding => ({ ticker, name: `${ticker} Inc`, sector, weight, shares });
const F: Snapshot = { fund: "F", asOf: "2026-01-02", holdings: [h("A", 0.5, "Tech"), h("B", 0.3, "Tech"), h("C", 0.2, "Energy")] };
const info = new Map([...securityInfo([F]), ["D", { name: "D Corp", sector: "Energy" }]]);
const positions = valuePositions(
  [
    { ticker: "F", quantity: 10 },
    { ticker: "A", quantity: 5 },
    { ticker: "D", quantity: 2 },
  ],
  { F: 100, A: 20, D: 50 }
);
const ex = lookThrough(positions, { F }, info);
const by = (t: string) => ex.find((e) => e.ticker === t)!;

describe("valuePositions", () => {
  test("quantity × price", () => {
    expect(positions.map((p) => p.value)).toEqual([1000, 100, 100]);
  });
  test("a missing or non-positive price throws", () => {
    expect(() => valuePositions([{ ticker: "X", quantity: 1 }], {})).toThrow("no price for X");
    expect(() => valuePositions([{ ticker: "X", quantity: 1 }], { X: 0 })).toThrow();
  });
});

describe("lookThrough", () => {
  test("direct + fund value × weight, largest first", () => {
    expect(ex.map((e) => [e.ticker, e.direct, e.viaFunds, e.total])).toEqual([
      ["A", 100, 500, 600],
      ["B", 0, 300, 300],
      ["C", 0, 200, 200],
      ["D", 100, 0, 100],
    ]);
  });
  test("shares of the account value", () => {
    expect(by("A").share).toBeCloseTo(0.5, 12);
    expect(by("B").share).toBeCloseTo(0.25, 12);
    expect(by("C").share).toBeCloseTo(1 / 6, 12);
    expect(by("D").share).toBeCloseTo(1 / 12, 12);
  });
  test("names and sectors: from the fund, then from info, else the ticker", () => {
    expect([by("A").name, by("D").name, by("D").sector]).toEqual(["A Inc", "D Corp", "Energy"]);
    const [x] = lookThrough(valuePositions([{ ticker: "Z", quantity: 1 }], { Z: 5 }), {}, new Map());
    expect([x.name, x.sector]).toEqual(["Z", "Unclassified"]);
  });
  test("weights short of 100 % go to one unallocated line, so the total reconciles", () => {
    const G: Snapshot = { fund: "G", asOf: "2026-01-02", holdings: [h("A", 0.6), h("B", 0.39)] };
    const e = lookThrough(valuePositions([{ ticker: "G", quantity: 1 }], { G: 1000 }), { G });
    expect(e.map((x) => [x.ticker, x.total])).toEqual([
      ["A", 600],
      ["B", 390],
      [UNALLOCATED, expect.closeTo(10, 9)],
    ]);
    expect(e.reduce((s, x) => s + x.total, 0)).toBeCloseTo(1000, 9);
  });
  test("two funds holding the same name add up", () => {
    const G: Snapshot = { fund: "G", asOf: "2026-01-02", holdings: [h("A", 1)] };
    const e = lookThrough(valuePositions([{ ticker: "F", quantity: 1 }, { ticker: "G", quantity: 1 }], { F: 100, G: 100 }), { F, G });
    expect(e.find((x) => x.ticker === "A")!.viaFunds).toBeCloseTo(150, 12);
  });
  test("an empty account gives no exposures", () => {
    expect(lookThrough([], { F })).toEqual([]);
  });
});

describe("sectorBreakdown", () => {
  test("Tech = A + B = 900 (0.75); Energy = C + D = 300 (0.25)", () => {
    expect(sectorBreakdown(ex)).toEqual([
      { sector: "Tech", value: 900, share: 0.75 },
      { sector: "Energy", value: 300, share: 0.25 },
    ]);
  });
});

describe("concentration", () => {
  test("top 2 = 0.75; HHI = .25 + .0625 + 1/36 + 1/144 = 0.3472…, effective N 2.88", () => {
    const c = concentration(ex, 2);
    expect(c.top.map((e) => e.ticker)).toEqual(["A", "B"]);
    expect(c.share).toBeCloseTo(0.75, 12);
    expect(c.hhi).toBeCloseTo(0.25 + 0.0625 + 1 / 36 + 1 / 144, 12);
    expect(c.effectiveN).toBeCloseTo(1 / (0.25 + 0.0625 + 1 / 36 + 1 / 144), 12);
  });
  test("cash and the unallocated line are not securities", () => {
    const G: Snapshot = { fund: "G", asOf: "d", holdings: [h("A", 0.5), h("CASH", 0.25)] };
    const c = concentration(lookThrough(valuePositions([{ ticker: "G", quantity: 1 }], { G: 100 }), { G }), 10);
    expect(c.top.map((e) => e.ticker)).toEqual(["A"]);
    expect([c.share, c.hhi]).toEqual([0.5, 0.25]);
  });
});

describe("overlapWithFund", () => {
  const o = overlapWithFund(ex, F);
  test("only direct holdings the fund also holds: A", () => {
    expect(o.lines).toHaveLength(1);
    expect(o.lines[0]).toMatchObject({ ticker: "A", direct: 100, viaFund: 500, total: 600, fundWeight: 0.5 });
    expect(o.lines[0].active).toBeCloseTo(0, 12);
    expect(o.doubledUp).toBe(100);
  });
  test("overlap = Σ min(account, fund) = 11/12", () => {
    expect(o.overlap).toBeCloseTo(11 / 12, 12);
  });
  test("an account that is just the fund overlaps 100 %", () => {
    const e = lookThrough(valuePositions([{ ticker: "F", quantity: 3 }], { F: 7 }), { F });
    expect(overlapWithFund(e, F).overlap).toBeCloseTo(1, 12);
    expect(overlapWithFund(e, F).lines).toEqual([]);
  });
});

describe("weightChanges", () => {
  // Every share count × 0.99 (redemptions), except B, whose count halves.
  const before: Snapshot = { fund: "F", asOf: "d1", holdings: [h("A", 0.5, "S", 1000), h("B", 0.3, "S", 1000), h("C", 0.15, "S", 1000), h("X", 0.05, "S", 1000)] };
  const after: Snapshot = { fund: "F", asOf: "d2", holdings: [h("A", 0.55, "S", 990), h("B", 0.15, "S", 500), h("C", 0.16, "S", 990), h("N", 0.14, "S", 50)] };
  const w = weightChanges(before, after);
  test("Δ in bp, largest first, with added and removed names", () => {
    expect(w.changes.map((c) => [c.ticker, Math.round(c.deltaBp)])).toEqual([
      ["B", -1500],
      ["N", 1400],
      ["A", 500],
      ["X", -500],
      ["C", 100],
    ]);
    expect([w.added, w.removed]).toEqual([["N"], ["X"]]);
  });
  test("the median share ratio is the fund flow; only B moved beyond it", () => {
    expect(w.fundFlow).toBeCloseTo(0.99, 12);
    expect(w.changes.filter((c) => c.kind === "shares changed").map((c) => c.ticker)).toEqual(["B"]);
    expect(w.changes.find((c) => c.ticker === "A")!.kind).toBe("price drift");
    expect(w.sharesChanged).toBe(1);
  });
  test("turnover = ½ Σ|Δw| = ½ (.15 + .14 + .05 + .05 + .01) = 0.20", () => {
    expect(w.turnover).toBeCloseTo(0.2, 12);
  });
  test("identical snapshots: no change, flow 1", () => {
    const s = weightChanges(before, before);
    expect([s.turnover, s.fundFlow, s.sharesChanged, s.added.length]).toEqual([0, 1, 0, 0]);
  });
});

describe("format", () => {
  test("usd, pct, bp", () => {
    expect(usd(518398.0043)).toBe("$518,398");
    expect(pct(0.08005296)).toBe("8.01%");
    expect(pct(-0.0123, 1)).toBe("−1.2%");
    expect([bp(3.21), bp(-56.52), bp(0)]).toEqual(["+3.2 bp", "−56.5 bp", "0.0 bp"]);
  });
});
