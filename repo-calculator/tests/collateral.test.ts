// Coupon dates and accrued interest (actual/actual ICMA, semiannual).
import { describe, expect, test } from "vitest";
import { accruedPer100, couponAmount, couponDates, couponPeriod, type Collateral } from "../src/collateral.js";
import { iso } from "../src/dates.js";
import { Dec } from "../src/money.js";
import { d } from "./helpers.js";

const note = (coupon: string, maturity: string): Collateral => ({
  cusip: "912828XXX",
  kind: "note",
  coupon: new Dec(coupon),
  maturityDate: d(maturity),
  face: new Dec(1_000_000),
});

describe("coupon schedule", () => {
  test("15 Feb / 15 Aug note: the period around 18 Nov 2026 is 184 days", () => {
    const p = couponPeriod(note("4.125", "2036-02-15"), d("2026-11-18"));
    expect([iso(p.previous), iso(p.next)]).toEqual(["2026-08-15", "2027-02-15"]);
  });
  test("month-end maturity pays on month ends (31 Oct -> 30 Apr)", () => {
    const p = couponPeriod(note("4.625", "2028-10-31"), d("2026-11-18"));
    expect([iso(p.previous), iso(p.next)]).toEqual(["2026-10-31", "2027-04-30"]);
    const feb = couponPeriod(note("4", "2028-02-29"), d("2026-11-18"));
    expect([iso(feb.previous), iso(feb.next)]).toEqual(["2026-08-31", "2027-02-28"]);
  });
  test("a coupon date is the start of its own period", () => {
    const p = couponPeriod(note("3.5", "2028-12-15"), d("2026-12-15"));
    expect(iso(p.previous)).toBe("2026-12-15");
  });
  test("coupon dates in (from, to]: start excluded, end included", () => {
    const c = note("3.5", "2028-12-15");
    expect(couponDates(c, d("2026-11-18"), d("2026-12-18")).map(iso)).toEqual(["2026-12-15"]);
    expect(couponDates(c, d("2026-12-15"), d("2026-12-18"))).toEqual([]);
    expect(couponDates(c, d("2026-11-18"), d("2026-12-15")).map(iso)).toEqual(["2026-12-15"]);
    expect(couponDates(c, d("2026-11-18"), d("2027-12-31")).map(iso)).toEqual(["2026-12-15", "2027-06-15", "2027-12-15"]);
  });
  test("bills have no coupons", () => {
    const bill: Collateral = { ...note("0", "2027-01-05"), kind: "bill" };
    expect(couponDates(bill, d("2026-11-18"), d("2027-01-05"))).toEqual([]);
    expect(accruedPer100(bill, d("2026-11-18")).isZero()).toBe(true);
  });
});

describe("accrued interest", () => {
  test("4.125% on 18 Nov 2026: 2.0625 x 95 / 184", () => {
    const a = accruedPer100(note("4.125", "2036-02-15"), d("2026-11-18"));
    expect(a.toFixed(10)).toBe(new Dec("2.0625").mul(95).div(184).toFixed(10));
    expect(a.toFixed(6)).toBe("1.064878");
  });
  test("zero on a coupon date, a full half coupon just before the next", () => {
    const c = note("3.5", "2028-12-15");
    expect(accruedPer100(c, d("2026-06-15")).isZero()).toBe(true);
    expect(accruedPer100(c, d("2026-12-14")).toFixed(6)).toBe(new Dec("1.75").mul(182).div(183).toFixed(6));
  });
  test("one coupon on the face: coupon / 2 / 100 x face", () => {
    expect(couponAmount({ ...note("3.5", "2028-12-15"), face: new Dec(50_000_000) }).toFixed(2)).toBe("875000.00");
  });
});
