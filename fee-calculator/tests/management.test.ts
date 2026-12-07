// Management fee: daily accrual vs quarterly on average / ending AUM.
import { describe, expect, test } from "vitest";
import { managementFee, parseManagementTerms } from "../src/management.js";
import { path, sample } from "./helpers.js";

const terms = (b: Record<string, unknown>) => parseManagementTerms({ annualRate: "0.015", ...b });

describe("daily accrual (ACT/365 on the prior NAV)", () => {
  test("by hand: $100m, 1.5%: Fri -> Mon accrues 3 days = 12,328.77", () => {
    const r = managementFee(path(["2025-01-03", "100000000"], ["2025-01-06", "101000000"], ["2025-01-07", "99000000"]), terms({}));
    // 100,000,000 x 0.015 x 3 / 365 = 12,328.767 ; 101,000,000 x 0.015 / 365 = 4,150.685
    expect(r.daily).toEqual([
      { date: "2025-01-06", days: 3, baseNav: "100000000.00", fee: "12328.77" },
      { date: "2025-01-07", days: 1, baseNav: "101000000.00", fee: "4150.68" },
    ]);
    expect(r.totalFee).toBe("16479.45");
    expect(r.quarters).toEqual([{ quarter: "2025-Q1", start: "2025-01-01", end: "2025-03-31", observations: 2, fee: "16479.45" }]);
  });
  test("ACT/360 charges 365/360 times as much over the same days", () => {
    const p = path(["2025-01-03", "100000000"], ["2025-01-06", "100000000"]);
    expect(managementFee(p, terms({ dayCount: "ACT_360" })).totalFee).toBe("12500.00");
  });
  test("daily-2025h1 sample: total 1,891,827.10, split by quarter", () => {
    const r = managementFee(sample("daily-2025h1"), terms({}));
    expect(r.daily).toHaveLength(129);
    expect(r.quarters.map((q) => [q.quarter, q.fee])).toEqual([
      ["2025-Q1", "935455.25"],
      ["2025-Q2", "956371.85"],
    ]);
    expect(r.totalFee).toBe("1891827.10");
  });
});

describe("quarterly charging", () => {
  test("average vs ending AUM on the daily sample (rate / 4 per full quarter)", () => {
    const avg = managementFee(sample("daily-2025h1"), terms({ method: "quarterly" }));
    expect(avg.quarters[0]).toMatchObject({ quarter: "2025-Q1", observations: 64, aum: "252963843.62", coveredDays: 90, quarterDays: 90, partial: false, fee: "948614.41" });
    expect(avg.totalFee).toBe("1907603.49");
    const end = managementFee(sample("daily-2025h1"), terms({ method: "quarterly", aum: "ending" }));
    expect(end.quarters.map((q) => q.aum)).toEqual(["255744396.92", "255983183.22"]);
    expect(end.totalFee).toBe("1918978.43");
  });
  test("by hand: ending AUM $120m at 1% = 300,000 a quarter", () => {
    const r = managementFee(path(["2024-12-31", "100000000"], ["2025-03-31", "120000000"]), parseManagementTerms({ annualRate: "0.01", method: "quarterly", aum: "ending" }));
    expect(r.quarters[0].fee).toBe("300000.00");
  });
  test("a path ending mid-quarter is pro-rated by covered days", () => {
    // 31 Mar -> 15 May = 45 of the quarter's 91 days: 100m x 1% / 4 x 45/91 = 123,626.37
    const r = managementFee(path(["2025-03-31", "100000000"], ["2025-05-15", "100000000"]), parseManagementTerms({ annualRate: "0.01", method: "quarterly", aum: "ending" }));
    expect(r.quarters[0]).toMatchObject({ coveredDays: 45, quarterDays: 91, partial: true, fee: "123626.37" });
  });
  test("daily accrual and quarterly-on-average agree to within 1% on a smooth path", () => {
    const d = Number(managementFee(sample("daily-2025h1"), terms({})).totalFee);
    const q = Number(managementFee(sample("daily-2025h1"), terms({ method: "quarterly" })).totalFee);
    expect(Math.abs(d - q) / q).toBeLessThan(0.01);
  });
});

describe("terms validation", () => {
  test("bad method, aum, dayCount and rate", () => {
    expect(() => terms({ method: "monthly" })).toThrow(/method must be daily or quarterly/);
    expect(() => terms({ method: "quarterly", aum: "peak" })).toThrow(/aum must be average or ending/);
    expect(() => terms({ aum: "ending" })).toThrow(/aum applies to method quarterly only/);
    expect(() => terms({ method: "quarterly", dayCount: "ACT_360" })).toThrow(/dayCount applies to method daily only/);
    expect(() => terms({ dayCount: "THIRTY_360_US" })).toThrow(/dayCount must be one of/);
    expect(() => parseManagementTerms({})).toThrow(/annualRate must be a number/);
    expect(() => parseManagementTerms({ annualRate: "-0.01" })).toThrow(/at least 0/);
  });
});
