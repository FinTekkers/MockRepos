/**
 * Expected values come from an independent Python implementation (datetime
 * coupon schedule, Newton's method on the same street-convention formula),
 * run on 7 Dec 2026, and from valuation-service's answer for 91282CPU9 on
 * the live /free/tips page (MockRepos tips/data/load.json): real yield
 * 2.738%, accrued $7.02 per $1,000 after the 1.03574 index ratio.
 */
import { describe, expect, test } from "vitest";
import {
  accruedInterest,
  cleanPriceFromYield,
  dirtyPriceFromYield,
  yieldFromCleanPrice,
} from "$lib/breakeven/yield";

const S = "2026-11-25";
const CPU9 = { coupon: 1.875, maturity: "2036-01-15" };

describe("yield", () => {
  test("a bond priced at par on a coupon date yields its coupon", () => {
    const b = { coupon: 4.25, maturity: "2031-11-15" };
    expect(yieldFromCleanPrice(b, "2026-11-15", 100)).toBeCloseTo(4.25, 10);
    expect(accruedInterest(b, "2026-11-15")).toBe(0);
  });

  test("price ↔ yield round trip", () => {
    const b = { coupon: 3.5, maturity: "2045-08-15" };
    const clean = cleanPriceFromYield(b, S, 5.123);
    expect(yieldFromCleanPrice(b, S, clean)).toBeCloseTo(5.123, 9);
  });

  test("TIPS 91282CPU9 at 93.0625: real yield 2.738076% (Python), 2.738 (valuation-service)", () => {
    const y = yieldFromCleanPrice(CPU9, S, 93.0625);
    expect(y).toBeCloseTo(2.738076, 5);
    expect(y.toFixed(3)).toBe("2.738");
  });

  test("CPU9 accrued: 0.677649 real per 100; × 1.03574 × 10 = $7.02 per $1,000", () => {
    const ai = accruedInterest(CPU9, S);
    expect(ai).toBeCloseTo(0.677649, 6);
    expect((ai * 1.03574 * 10).toFixed(2)).toBe("7.02");
  });

  test("nominals checked in Python", () => {
    expect(yieldFromCleanPrice({ coupon: 4, maturity: "2035-11-15" }, S, 94.28125)).toBeCloseTo(4.791486, 5);
    expect(yieldFromCleanPrice({ coupon: 4.125, maturity: "2036-02-15" }, S, 95.03125)).toBeCloseTo(4.7972, 4);
    expect(yieldFromCleanPrice({ coupon: 4.5, maturity: "2036-02-15" }, S, 99.25)).toBeCloseTo(4.599854, 5);
    expect(yieldFromCleanPrice({ coupon: 4.625, maturity: "2040-02-15" }, S, 96.5625)).toBeCloseTo(4.982316, 5);
  });

  test("last coupon period uses the simple-interest form", () => {
    const b = { coupon: 2.375, maturity: "2027-01-15" };
    expect(yieldFromCleanPrice(b, S, 99.75)).toBeCloseTo(4.153653, 5);
    // by hand: (100 + 1.1875) / (99.75 + AI) = 1 + w·y/2, w = 51/184
    const ai = (1.1875 * 133) / 184;
    const y = ((101.1875 / (99.75 + ai) - 1) * 2 * 184) / 51;
    expect(dirtyPriceFromYield(b, S, y * 100)).toBeCloseTo(99.75 + ai, 10);
  });

  test("a non-positive price is rejected", () => {
    expect(() => yieldFromCleanPrice(CPU9, S, 0)).toThrow(/positive/);
  });
});
