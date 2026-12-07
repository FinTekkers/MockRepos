/**
 * Price → yield. The expected yields were computed independently in Python
 * (decimal arithmetic, a hand-written schedule and a secant solver), from
 * the recorded FedInvest prices on 25 Nov 2026:
 *
 *   10Y 91282CRX1 5% 15 Nov 2036 @ 101.4375: accrued 2.5 × 10/181 = 0.138122,
 *       yield 4.816578 %
 *   20Y 912810UX4 5 1/8% 15 Aug 2046 @ 98.25: accrued 2.5625 × 102/184 = 1.420516,
 *       yield 5.268057 %
 *   2Y  91282CRU7 4 5/8% 31 Oct 2028 @ 100.03125: accrued 0.319406, yield 4.606190 %
 *   1M bill 912797TC1 @ 99.672944, 29 days: BEY 4.129902 %, discount 4.060006 %
 *   1Y bill 912797WT0 @ 95.965361, 337 days: BEY (quadratic) 4.507018 %
 */
import { describe, expect, test } from "vitest";
import {
  accruedInterest,
  billDiscountRate,
  billYield,
  couponSchedule,
  dirtyFromYield,
  solve,
  yieldToMaturity,
} from "$lib/curve/bond";
import type { Treasury } from "$lib/curve/types";

const SETTLE = "2026-11-25";
const note = (coupon: number, maturityDate: string, issueDate = "2026-11-16"): Treasury => ({
  uuid: maturityDate,
  cusip: "TEST",
  kind: "note",
  coupon,
  issueDate,
  datedDate: issueDate,
  maturityDate,
});
const bill = (maturityDate: string): Treasury => ({ ...note(0, maturityDate), kind: "bill" });
const TEN = note(5, "2036-11-15");
const TWENTY = { ...note(5.125, "2046-08-15", "2026-08-31"), kind: "bond" as const };
const TWO = note(4.625, "2028-10-31", "2026-11-02");

describe("couponSchedule", () => {
  test("semiannual from maturity, previous coupon before settlement", () => {
    const s = couponSchedule(TEN, SETTLE);
    expect(s.previous).toBe("2026-11-15");
    expect(s.flows).toHaveLength(20);
    expect(s.flows[0]).toEqual({ date: "2027-05-15", amount: 2.5 });
    expect(s.flows[19]).toEqual({ date: "2036-11-15", amount: 102.5 });
  });

  test("a month-end maturity pays on month ends", () => {
    const s = couponSchedule(TWO, SETTLE);
    expect(s.previous).toBe("2026-10-31");
    expect(s.flows.map((f) => f.date)).toEqual(["2027-04-30", "2027-10-31", "2028-04-30", "2028-10-31"]);
  });

  test("a bill is one payment of 100; a matured note throws", () => {
    expect(couponSchedule(bill("2027-10-28"), SETTLE).flows).toEqual([{ date: "2027-10-28", amount: 100 }]);
    expect(() => couponSchedule(note(4, "2026-11-15"), SETTLE)).toThrow(/matures/);
  });
});

describe("accrued interest (ACT/ACT)", () => {
  test("matches the hand computation", () => {
    expect(accruedInterest(TEN, SETTLE)).toBeCloseTo(0.138122, 6);
    expect(accruedInterest(TWENTY, SETTLE)).toBeCloseTo(1.420516, 6);
    expect(accruedInterest(TWO, SETTLE)).toBeCloseTo(0.319406, 6);
  });

  test("is zero on a coupon date and for bills", () => {
    expect(accruedInterest(TEN, "2026-11-15")).toBe(0);
    expect(accruedInterest(bill("2027-10-28"), SETTLE)).toBe(0);
  });
});

describe("yield to maturity", () => {
  test("street yields match the independent Python computation", () => {
    expect(yieldToMaturity(TEN, SETTLE, 101.4375)).toBeCloseTo(0.04816578, 8);
    expect(yieldToMaturity(TWENTY, SETTLE, 98.25)).toBeCloseTo(0.05268057, 8);
    expect(yieldToMaturity(TWO, SETTLE, 100.03125)).toBeCloseTo(0.0460619, 8);
  });

  test("on a coupon date, a bond priced at par yields its coupon", () => {
    expect(yieldToMaturity(TEN, "2026-11-15", 100)).toBeCloseTo(0.05, 10);
  });

  test("yield → dirty price → yield round-trips", () => {
    const dirty = dirtyFromYield(TWENTY, SETTLE, 0.0525);
    const clean = dirty - accruedInterest(TWENTY, SETTLE);
    expect(yieldToMaturity(TWENTY, SETTLE, clean)).toBeCloseTo(0.0525, 10);
  });

  test("bills: bond-equivalent yield, simple and quadratic, and discount rate", () => {
    expect(billYield(99.672944, 29)).toBeCloseTo(0.04129902, 8);
    expect(billDiscountRate(99.672944, 29)).toBeCloseTo(0.04060006, 8);
    expect(billYield(95.965361, 337)).toBeCloseTo(0.04507018, 8);
    expect(yieldToMaturity(bill("2027-10-28"), SETTLE, 95.965361)).toBeCloseTo(0.04507018, 8);
  });

  test("the two bill formulas meet at half a year", () => {
    // Just past half a year the quadratic is within 0.1 bp of simple interest.
    const p = 97.8;
    const simple = ((100 - p) / p) * (365 / 183);
    expect(Math.abs(billYield(p, 183) - simple)).toBeLessThan(1e-5);
  });

  test("solve finds a root and refuses a bracket without one", () => {
    expect(solve((x) => x * x - 2, 0, 2)).toBeCloseTo(Math.SQRT2, 12);
    expect(() => solve((x) => x * x + 1, 0, 2)).toThrow(/sign change/);
  });
});
