import { describe, expect, test } from "vitest";
import { buildBreakevens, nominalCurve, readCurve } from "$lib/breakeven/breakeven";
import { cleanPriceFromYield } from "$lib/breakeven/yield";
import type { PricedBond } from "$lib/breakeven/types";

const S = "2026-11-25";
const note = (cusip: string, maturity: string, y: number, coupon = 4): PricedBond => ({
  cusip,
  kind: "NOTE",
  coupon,
  maturity,
  datedDate: null,
  price: cleanPriceFromYield({ coupon, maturity }, S, y),
});
const cpi = [
  { date: "2026-08-01", close: 334.98 },
  { date: "2026-09-01", close: 336.94 },
];

describe("nominal curve", () => {
  const curve = nominalCurve(
    [note("A", "2030-01-15", 4.0), note("B", "2032-01-15", 4.4), note("C", "2032-01-15", 4.6, 2), { ...note("D", "2027-05-15", 4), maturity: "2026-11-25" }],
    S
  );

  test("one point per maturity (mean yield); matured bonds dropped", () => {
    expect(curve.map((p) => p.maturity)).toEqual(["2030-01-15", "2032-01-15"]);
    expect(curve[1].yield).toBeCloseTo(4.5, 9);
    expect(curve[1].cusips).toEqual(["B", "C"]);
  });

  test("exact, interpolated (linear in days) and flat-extrapolated reads", () => {
    expect(readCurve(curve, "2030-01-15")).toMatchObject({ how: "exact" });
    const mid = readCurve(curve, "2031-01-15");
    const t = 365 / 730;
    expect(mid.how).toBe("interpolated");
    expect(mid.yield).toBeCloseTo(4.0 + t * 0.5, 9);
    expect(readCurve(curve, "2027-01-15")).toMatchObject({ how: "extrapolated", yield: curve[0].yield });
    expect(readCurve(curve, "2040-01-15")).toMatchObject({ how: "extrapolated", yield: curve[1].yield });
    expect(() => readCurve([], "2030-01-15")).toThrow(/empty/);
  });
});

describe("buildBreakevens", () => {
  const tips: PricedBond = {
    cusip: "T1",
    kind: "TIPS",
    coupon: 1.875,
    maturity: "2031-01-15",
    datedDate: "2026-01-15",
    baseCpi: 324.93471,
    price: cleanPriceFromYield({ coupon: 1.875, maturity: "2031-01-15" }, S, 2.0),
  };
  const nominals = [note("A", "2030-01-15", 4.0), note("B", "2032-01-15", 4.5)];

  test("breakeven = interpolated nominal − real yield", () => {
    const r = buildBreakevens({ tips: [tips], nominals, cpi, settlement: S });
    expect(r.rows).toHaveLength(1);
    const row = r.rows[0];
    expect(row.realYield).toBeCloseTo(2.0, 9);
    expect(row.nominalYield).toBeCloseTo(4.25, 9);
    expect(row.breakeven).toBeCloseTo(2.25, 9);
    expect(row.nominalFrom).toEqual(["A", "B"]);
    expect(row.indexRatio).toBe(1.03574);
    expect(row.adjustedPrice).toBeCloseTo(tips.price * 1.03574, 12);
    expect(r.referenceCpi?.value).toBe(336.548);
  });

  test("no CPI for the settlement months: TIPS skipped with the reason", () => {
    const r = buildBreakevens({ tips: [tips], nominals, cpi: [], settlement: S });
    expect(r.rows).toEqual([]);
    expect(r.referenceCpi).toBeNull();
    expect(r.skipped[0]).toMatchObject({ cusip: "T1" });
    expect(r.skipped[0].reason).toMatch(/No CPI-U/);
  });

  test("no nominals, or a TIPS with no base CPI, is skipped", () => {
    expect(buildBreakevens({ tips: [tips], nominals: [], cpi, settlement: S }).skipped[0].reason).toMatch(
      /no nominal curve/
    );
    const { baseCpi: _, ...noBase } = tips;
    expect(buildBreakevens({ tips: [noBase], nominals, cpi, settlement: S }).skipped[0].reason).toMatch(/Base CPI/);
  });

  test("an unpriceable nominal is skipped, not fatal", () => {
    const bad = { ...note("X", "2031-06-15", 4), price: 1e6 };
    const r = buildBreakevens({ tips: [tips], nominals: [...nominals, bad], cpi, settlement: S });
    expect(r.skipped.map((s) => s.cusip)).toEqual(["X"]);
    expect(r.rows).toHaveLength(1);
  });
});
