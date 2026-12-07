// Date helpers and Treasury accrued interest, against hand-worked values.
import { describe, expect, test } from "vitest";
import { accruedInterest, couponAmount, couponPeriod, couponsBetween } from "$lib/nav/bonds";
import { addMonths, daysBetween, isMonthEnd } from "$lib/nav/money";
import type { BondHolding } from "$lib/nav/types";

const cjn2: BondHolding = { kind: "bond", id: "91282CJN2", name: "UST 4.375% 2028", face: "12000000", coupon: "0.04375", maturity: "2028-11-30" };
const cpj4: BondHolding = { kind: "bond", id: "91282CPJ4", name: "UST 4% 2035", face: "10000000", coupon: "0.04", maturity: "2035-11-15" };

describe("dates", () => {
  test("daysBetween counts calendar days (Fri -> Mon is 3)", () => {
    expect(daysBetween("2026-09-04", "2026-09-08")).toBe(4);
    expect(daysBetween("2026-11-13", "2026-11-16")).toBe(3);
    expect(daysBetween("2026-05-31", "2026-11-30")).toBe(183);
  });
  test("addMonths clamps, and keeps month ends with endOfMonth", () => {
    expect(addMonths("2028-11-30", -6)).toBe("2028-05-30");
    expect(addMonths("2028-11-30", -6, true)).toBe("2028-05-31");
    expect(addMonths("2035-11-15", -18)).toBe("2034-05-15");
    expect(isMonthEnd("2028-11-30")).toBe(true);
    expect(isMonthEnd("2035-11-15")).toBe(false);
  });
  test("rejects a non-date", () => {
    expect(() => daysBetween("2026-02-30", "2026-03-01")).toThrow(/calendar date/);
    expect(() => daysBetween("2026-9-1", "2026-09-02")).toThrow(/YYYY-MM-DD/);
  });
});

describe("coupon schedule", () => {
  test("month-end note pays on month ends: 31 May / 30 Nov", () => {
    expect(couponPeriod(cjn2, "2026-09-01")).toEqual({ last: "2026-05-31", next: "2026-11-30" });
  });
  test("mid-month note: 15 May / 15 Nov, and the coupon date starts the next period", () => {
    expect(couponPeriod(cpj4, "2026-11-14")).toEqual({ last: "2026-05-15", next: "2026-11-15" });
    expect(couponPeriod(cpj4, "2026-11-15")).toEqual({ last: "2026-11-15", next: "2027-05-15" });
  });
  test("couponsBetween: after `from`, on or before `to` (weekend coupon received Monday)", () => {
    expect(couponsBetween(cpj4, "2026-11-13", "2026-11-16")).toEqual(["2026-11-15"]);
    expect(couponsBetween(cpj4, "2026-11-16", "2026-11-25")).toEqual([]);
    expect(couponsBetween(cjn2, "2026-09-01", "2026-11-25")).toEqual([]);
    expect(couponsBetween(cjn2, "2026-05-30", "2026-12-01")).toEqual(["2026-05-31", "2026-11-30"]);
  });
  test("a matured bond throws", () => {
    expect(() => couponPeriod(cjn2, "2028-11-30")).toThrow(/matured/);
  });
});

describe("accrued interest (ACT/ACT)", () => {
  test("coupon payment is face x coupon / 2", () => {
    expect(couponAmount(cjn2).toFixed(2)).toBe("262500.00");
    expect(couponAmount(cpj4).toFixed(2)).toBe("200000.00");
  });
  test("1 Sep 2026, by hand: 262,500 x 93/183 and 200,000 x 109/184", () => {
    // 31 May -> 1 Sep = 93 days of 183; 15 May -> 1 Sep = 109 days of 184.
    expect(accruedInterest(cjn2, "2026-09-01").toFixed(2)).toBe("133401.64");
    expect(accruedInterest(cpj4, "2026-09-01").toFixed(2)).toBe("118478.26");
  });
  test("zero on the coupon date, one day of the 181-day period after it", () => {
    expect(accruedInterest(cpj4, "2026-11-15").toFixed(2)).toBe("0.00");
    // 15 Nov 2026 -> 15 May 2027 is 181 days.
    expect(accruedInterest(cpj4, "2026-11-16").toFixed(2)).toBe((200000 / 181).toFixed(2));
  });
});
