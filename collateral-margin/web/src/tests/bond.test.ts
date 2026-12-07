// Coupon periods and accrued interest ($lib/margin/bond.ts).
import { describe, expect, test } from "vitest";
import { accruedPer100, couponPeriod, Dec } from "$lib/margin/bond";
import type { Treasury } from "$lib/margin/types";

const t = (coupon: number, maturityDate: string): Treasury => ({
  uuid: "u",
  cusip: "X",
  kind: "note",
  coupon,
  issueDate: "2020-01-01",
  maturityDate,
});

describe("coupon period", () => {
  test("15 May / 15 Nov", () => {
    expect(couponPeriod(t(4.5, "2027-05-15"), "2026-11-25")).toEqual({ previous: "2026-11-15", next: "2027-05-15" });
  });
  test("month-end maturity pays on month ends", () => {
    expect(couponPeriod(t(4, "2031-01-31"), "2026-11-25")).toEqual({ previous: "2026-07-31", next: "2027-01-31" });
  });
  test("a coupon date starts its own period", () => {
    expect(couponPeriod(t(3.5, "2028-12-15"), "2026-12-15").previous).toBe("2026-12-15");
  });
});

describe("accrued interest", () => {
  test("actual/actual: coupon / 2 x days / period", () => {
    expect(accruedPer100(t(4.25, "2028-01-15"), "2026-11-25").toFixed(10)).toBe(new Dec("2.125").mul(133).div(184).toFixed(10));
  });
  test("zero for a bill and on a coupon date", () => {
    expect(accruedPer100({ ...t(0, "2027-01-05"), kind: "bill" }, "2026-11-25").isZero()).toBe(true);
    expect(accruedPer100(t(4.5, "2027-05-15"), "2026-11-15").isZero()).toBe(true);
  });
});
