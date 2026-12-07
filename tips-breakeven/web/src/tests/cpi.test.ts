import { describe, expect, test } from "vitest";
import { cpiByMonth, indexRatio, referenceCpi, roundTo, TREASURY_TIPS_INDEX } from "$lib/breakeven/cpi";

// CPI-U NSA levels as recorded (data/prices/CPI-U.jsonl).
const closes = [
  { date: "2025-09-01", close: 324.8 },
  { date: "2025-11-01", close: 324.122 },
  { date: "2026-08-01", close: 334.98 },
  { date: "2026-09-01", close: 336.94 },
];
const cpi = cpiByMonth(closes);

describe("reference CPI and index ratio", () => {
  test("25 Nov 2026: Aug + 24/30 of (Sep − Aug) = 336.548, as valuation-service", () => {
    const r = referenceCpi("2026-11-25", cpi);
    expect(r).toEqual({ value: 336.548, months: ["2026-08", "2026-09"] });
  });

  test("index ratio for 91282CPU9 (base CPI 324.93471) is 1.03574, as valuation-service", () => {
    expect(indexRatio(336.548, 324.93471)).toBe(1.03574);
  });

  test("the 1st of the month is exactly CPI(M−3)", () => {
    expect(referenceCpi("2026-11-01", cpi).value).toBe(334.98);
  });

  test("October 2025 (never published) uses Treasury's 325.604", () => {
    expect(TREASURY_TIPS_INDEX["2025-10"]).toBe(325.604);
    const r = referenceCpi("2026-01-15", cpi);
    expect(r.months).toEqual(["2025-10", "2025-11"]);
    expect(r.value).toBe(roundTo(325.604 + (14 / 31) * (324.122 - 325.604), 5));
  });

  test("a missing month is an error, never a guess", () => {
    expect(() => referenceCpi("2027-01-10", cpi)).toThrow(/No CPI-U for 2026-10/);
    expect(() => indexRatio(300, 0)).toThrow(/positive/);
  });

  test("roundTo rounds half away from zero on the decimal value", () => {
    expect(roundTo(1.035745, 5)).toBe(1.03575);
    expect(roundTo(-2.5, 0)).toBe(-3);
    expect(roundTo(336.5480000001, 5)).toBe(336.548);
  });
});
