import { describe, expect, test } from "vitest";
import {
  addMonths,
  blsPct,
  change,
  convert,
  isMonth,
  missingMonths,
  monthsBetween,
  monthsFromCloses,
  roundTo,
  toSeries,
  yoyTable,
} from "$lib/cpi/calc";

// Recorded CPI-U NSA levels (data/prices/CPI-U.jsonl).
const months = [
  { month: "2016-06", index: 241.018 },
  { month: "2021-06", index: 271.696 },
  { month: "2022-05", index: 292.296 },
  { month: "2022-06", index: 296.311 },
  { month: "2025-09", index: 324.8 },
  { month: "2025-11", index: 324.122 },
  { month: "2026-09", index: 336.94 },
  { month: "2026-10", index: 337.511 },
];
const series = toSeries(months);

describe("months", () => {
  test("addMonths, monthsBetween and isMonth", () => {
    expect(addMonths("2026-10", -12)).toBe("2025-10");
    expect(addMonths("2025-12", 1)).toBe("2026-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(monthsBetween("2016-06", "2026-06")).toBe(120);
    expect(monthsBetween("2026-10", "2026-01")).toBe(-9);
    expect(isMonth("2026-10")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("Oct 2026")).toBe(false);
  });

  test("monthsFromCloses: one per month, sorted, later duplicate wins", () => {
    const out = monthsFromCloses([
      { date: "2026-02-01", close: 2 },
      { date: "2026-01-01", close: 1 },
      { date: "2026-02-01", close: 3 },
    ]);
    expect(out).toEqual([
      { month: "2026-01", index: 1 },
      { month: "2026-02", index: 3 },
    ]);
  });

  test("missingMonths finds the gap", () => {
    expect(missingMonths(months.slice(4, 6))).toEqual(["2025-10"]);
    expect(missingMonths([])).toEqual([]);
  });
});

describe("convert", () => {
  test("$100 in Jun 2021 is $109.06 in Jun 2022 dollars (by hand: 100 × 296.311 / 271.696)", () => {
    const r = convert(series, 100, "2021-06", "2022-06");
    if (!r.ok) throw new Error(r.error);
    expect(r.value).toBeCloseTo(109.05975798, 7);
    expect(r.cumulative).toBeCloseTo(0.0905975798, 9);
    expect(r.months).toBe(12);
    expect(r.annualised).toBeCloseTo(r.cumulative, 12);
  });

  test("annualised over 6 years: (296.311 / 241.018)^(1/6) − 1 = 3.5022% (Python)", () => {
    const r = convert(series, 1000, "2016-06", "2022-06");
    if (!r.ok) throw new Error(r.error);
    expect(r.months).toBe(72);
    expect(r.annualised).toBeCloseTo(Math.pow(296.311 / 241.018, 1 / 6) - 1, 12);
    expect(r.annualised).toBeCloseTo(0.0350223, 6);
  });

  test("backwards in time deflates; the same month has no annualised rate", () => {
    const back = convert(series, 109.06, "2022-06", "2021-06");
    expect(back.ok && back.value).toBeCloseTo(100.0002, 3);
    const same = convert(series, 50, "2026-10", "2026-10");
    expect(same.ok && same.value).toBe(50);
    expect(same.ok && same.annualised).toBeNull();
  });

  test("errors: a missing month, a non-month, no amount", () => {
    expect(convert(series, 100, "2025-10", "2026-10")).toEqual({ ok: false, error: "No CPI-U reading for 2025-10" });
    expect(convert(series, 100, "2026-1", "2026-10")).toEqual({ ok: false, error: "Not a month: 2026-1" });
    expect(convert(series, NaN, "2025-09", "2026-10")).toEqual({ ok: false, error: "Enter an amount" });
  });
});

describe("changes and the YoY table", () => {
  test("12-month and 1-month change; null across the Oct 2025 gap", () => {
    expect(change(series, "2022-06", 12)).toBeCloseTo(296.311 / 271.696 - 1, 12);
    expect(change(series, "2022-06", 1)).toBeCloseTo(296.311 / 292.296 - 1, 12);
    expect(change(series, "2026-10", 12)).toBeNull();
    expect(change(series, "2025-11", 1)).toBeNull();
  });

  test("yoyTable: newest first, inclusive range", () => {
    const rows = yoyTable(months, "2025-09", "2026-09");
    expect(rows.map((r) => r.month)).toEqual(["2026-09", "2025-11", "2025-09"]);
    expect(rows[0].yoy).toBeCloseTo(336.94 / 324.8 - 1, 12);
    expect(rows[1].yoy).toBeNull();
    expect(yoyTable(months)).toHaveLength(months.length);
  });

  test("BLS-style rounding to one decimal, half away from zero", () => {
    expect(blsPct(0.0905975798)).toBe(9.1);
    expect(blsPct(0.02888)).toBe(2.9);
    expect(blsPct(0.0125)).toBe(1.3);
    expect(blsPct(-0.0125)).toBe(-1.3);
    expect(roundTo(2.675, 2)).toBe(2.68);
  });
});
