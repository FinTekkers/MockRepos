// The spread maths on synthetic inputs: identities that must hold whatever
// the market did. The real dates are in page-load.test.ts.
import { describe, expect, test } from "vitest";
import {
  BENCHMARK_COUNT,
  pvWithSpread,
  spreadHistory,
  spreadRow,
  toBp,
  treasuryCurve,
  treasuryYieldAt,
  zSpread,
  type TreasuryCurve,
} from "$lib/spread/spread";
import { bondAccrued, bondYield } from "$lib/spread/corporate";
import { CRWV, tsy } from "./fixtures";

const FLAT5 = [
  { t: 0.1, rate: 0.05 },
  { t: 10, rate: 0.05 },
];
const SLOPED = [
  { t: 0.25, rate: 0.04 },
  { t: 2, rate: 0.042 },
  { t: 5, rate: 0.045 },
  { t: 10, rate: 0.048 },
];
const curve = (nodes = SLOPED): TreasuryCurve => ({
  date: "2026-11-25",
  benchmarks: [
    { label: "3Y", cusip: "A", years: 3, ytm: 0.044 },
    { label: "5Y", cusip: "B", years: 5, ytm: 0.046 },
  ],
  nodes,
});

describe("Z-spread", () => {
  test("recovers the spread a price was built with (flat and sloped curves)", () => {
    for (const nodes of [FLAT5, SLOPED]) {
      for (const s of [0, 0.0125, 0.1167]) {
        const dirty = pvWithSpread(CRWV, nodes, "2026-11-25", s);
        expect(zSpread(CRWV, nodes, "2026-11-25", dirty)).toBeCloseTo(s, 12);
      }
    }
  });

  test("a zero spread is the plain curve PV; a higher price means a lower spread", () => {
    const base = pvWithSpread(CRWV, SLOPED, "2026-11-25", 0);
    expect(base).toBeGreaterThan(100); // 9.25% coupons on a ~4.5% curve
    const cheap = zSpread(CRWV, SLOPED, "2026-11-25", 80);
    const rich = zSpread(CRWV, SLOPED, "2026-11-25", 90);
    expect(cheap).toBeGreaterThan(rich);
  });
});

describe("G-spread", () => {
  test("Treasury yield: linear between benchmarks, flat beyond", () => {
    expect(treasuryYieldAt(curve(), 4)).toBeCloseTo(0.045, 15);
    expect(treasuryYieldAt(curve(), 1)).toBe(0.044);
    expect(treasuryYieldAt(curve(), 7)).toBe(0.046);
  });

  test("spreadRow: G = yield − Treasury yield at maturity; Z reprices exactly", () => {
    const r = spreadRow(CRWV, { date: "2026-11-25", price: 81.744 }, curve());
    expect(r.accrued).toBeCloseTo(bondAccrued(CRWV, "2026-11-25"), 15);
    expect(r.ytm).toBeCloseTo(bondYield(CRWV, "2026-11-25", 81.744), 15);
    expect(r.gSpread).toBeCloseTo(r.ytm - treasuryYieldAt(curve(), r.years), 15);
    expect(Math.abs(r.repriced - r.dirty)).toBeLessThan(1e-9);
    expect(r.years).toBeCloseTo(1284 / 365, 12);
  });

  test("toBp", () => {
    expect(toBp(0.0125)).toBeCloseTo(125, 10);
  });
});

describe("treasuryCurve and spreadHistory", () => {
  // Thirteen synthetic Treasuries maturing at each benchmark target, bills at 99, coupons at 100.25 (not FedInvest's 100 placeholder).
  const D = "2026-11-25";
  const bills = ["2026-12-26", "2027-01-25", "2027-02-24", "2027-03-26", "2027-05-26", "2027-11-24"].map((m, i) =>
    tsy(`B${i}`, "bill", 0, "2026-05-28", m)
  );
  const notes = [2, 3, 5, 7, 10, 20, 30].map((n) => tsy(`N${n}`, n >= 20 ? "bond" : "note", 4.5, "2026-11-15", `${2026 + n}-11-15`));
  const all = [...bills, ...notes];
  const quotes = all.map((t) => ({ uuid: t.uuid, price: t.kind === "bill" ? 99 : 100.25 }));

  test("a full set of 13 builds the curve; fewer throws", () => {
    expect(BENCHMARK_COUNT).toBe(13);
    const c = treasuryCurve(all, { date: D, quotes });
    expect(c.benchmarks.map((b) => b.label)).toEqual(["1M", "2M", "3M", "4M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]);
    expect(c.nodes).toHaveLength(13);
    expect(() => treasuryCurve(all, { date: D, quotes: quotes.slice(1) })).toThrow(/12 of 13/);
  });

  test("dates without prices or a full set are skipped, with a reason", () => {
    const h = spreadHistory(
      CRWV,
      [
        { date: "2026-11-26", price: 82 },
        { date: D, price: 81.744 },
        { date: "2026-11-24", price: 84.322 },
      ],
      all,
      [
        { date: D, quotes },
        { date: "2026-11-24", quotes: quotes.slice(0, 2) },
      ]
    );
    expect(h.rows.map((r) => r.date)).toEqual([D]);
    expect(h.skipped).toEqual([
      { date: "2026-11-24", reason: "2 of 13 benchmarks priced" },
      { date: "2026-11-26", reason: "no Treasury prices" },
    ]);
  });
});
