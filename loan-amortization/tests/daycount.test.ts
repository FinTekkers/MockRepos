// Day counts come from ledger-models (wrappers/models/security/day_count.js);
// the interest amounts are decimal.js.
import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";
import { accrue, days, Dec, perDiem } from "../src/money.js";

const d = (s: string) => DateTime.fromISO(s, { zone: "utc" });

describe("day count", () => {
  test("30/360 US vs actual days across February", () => {
    expect(days("THIRTY_360_US", d("2026-01-31"), d("2026-03-01"))).toBe(31);
    expect(days("ACT_360", d("2026-01-31"), d("2026-03-01"))).toBe(29);
    expect(days("ACT_365_FIXED", d("2026-01-31"), d("2026-03-01"))).toBe(29);
  });
  test("30/360 treats every whole month as 30 days", () => {
    expect(days("THIRTY_360_US", d("2026-01-15"), d("2026-02-15"))).toBe(30);
    expect(days("THIRTY_360_US", d("2026-01-15"), d("2027-01-15"))).toBe(360);
    expect(days("ACT_365_FIXED", d("2028-01-15"), d("2029-01-15"))).toBe(366);
  });
  test("start after end throws", () => {
    expect(() => days("ACT_360", d("2026-02-01"), d("2026-01-01"))).toThrow();
  });
  test("accrual: balance x rate x days / basis, rounded to cents", () => {
    const b = new Dec(100000);
    const r = new Dec("0.05");
    expect(accrue(b, r, "ACT_360", d("2026-01-01"), d("2026-01-31")).toFixed(2)).toBe("416.67");
    expect(accrue(b, r, "ACT_365_FIXED", d("2026-01-01"), d("2026-01-31")).toFixed(2)).toBe("410.96");
    expect(accrue(b, r, "THIRTY_360_US", d("2026-01-01"), d("2026-01-31")).toFixed(2)).toBe("416.67");
    expect(perDiem(b, r, "ACT_365_FIXED").toDecimalPlaces(4).toFixed(4)).toBe("13.6986");
  });
});
