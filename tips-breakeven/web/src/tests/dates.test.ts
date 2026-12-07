import { describe, expect, test } from "vitest";
import { addMonths, couponPeriod, daysBetween, isMonthEnd, toUtc } from "$lib/breakeven/dates";

describe("dates", () => {
  test("daysBetween counts actual days, leap years included", () => {
    expect(daysBetween("2026-11-25", "2027-01-15")).toBe(51);
    expect(daysBetween("2028-02-01", "2028-03-01")).toBe(29);
    expect(daysBetween("2027-01-15", "2026-11-25")).toBe(-51);
  });

  test("toUtc rejects a non-date", () => {
    expect(() => toUtc("2026-13-45")).toThrow(/Not a date/);
    expect(() => toUtc("25 Nov 2026")).toThrow(/Not a date/);
  });

  test("addMonths clamps, or keeps month-end with eom", () => {
    expect(addMonths("2036-01-15", -6)).toBe("2035-07-15");
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2027-02-28", -6, true)).toBe("2026-08-31");
    expect(addMonths("2028-04-30", -2, true)).toBe("2028-02-29");
    expect(isMonthEnd("2027-02-28")).toBe(true);
    expect(isMonthEnd("2028-02-28")).toBe(false);
  });

  test("15th-of-month TIPS: the period around 25 Nov 2026", () => {
    expect(couponPeriod("2036-01-15", "2026-11-25")).toEqual({
      prev: "2026-07-15",
      next: "2027-01-15",
      remaining: 19,
    });
  });

  test("a month-end note pays on month ends (30 Apr / 31 Oct)", () => {
    expect(couponPeriod("2028-04-30", "2026-11-25")).toEqual({
      prev: "2026-10-31",
      next: "2027-04-30",
      remaining: 3,
    });
  });

  test("settling on a coupon date starts the next period", () => {
    const p = couponPeriod("2030-05-15", "2026-11-15");
    expect(p.prev).toBe("2026-11-15");
    expect(p.next).toBe("2027-05-15");
    expect(p.remaining).toBe(7);
  });

  test("last period and settlement at or after maturity", () => {
    expect(couponPeriod("2027-01-15", "2026-11-25").remaining).toBe(1);
    expect(() => couponPeriod("2026-11-25", "2026-11-25")).toThrow(/not before maturity/);
  });
});
