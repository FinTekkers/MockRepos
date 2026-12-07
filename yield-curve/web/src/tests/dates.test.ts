import { describe, expect, test } from "vitest";
import { addDays, addMonths, daysBetween, isMonthEnd, yearsBetween } from "$lib/curve/dates";

describe("dates", () => {
  test("daysBetween counts actual days, across a leap day", () => {
    expect(daysBetween("2026-11-25", "2026-12-24")).toBe(29);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2026-12-24", "2026-11-25")).toBe(-29);
  });

  test("addMonths clamps to the month's length", () => {
    expect(addMonths("2026-08-31", -6)).toBe("2026-02-28");
    expect(addMonths("2028-08-31", -6)).toBe("2028-02-29");
    expect(addMonths("2036-11-15", -6)).toBe("2036-05-15");
    expect(addMonths("2026-01-15", 13)).toBe("2027-02-15");
  });

  test("addMonths with the end-of-month rule lands on month ends", () => {
    expect(addMonths("2028-10-31", -6, true)).toBe("2028-04-30");
    expect(addMonths("2027-02-28", 6, true)).toBe("2027-08-31");
  });

  test("isMonthEnd", () => {
    expect(isMonthEnd("2028-10-31")).toBe(true);
    expect(isMonthEnd("2027-02-28")).toBe(true);
    expect(isMonthEnd("2028-02-28")).toBe(false);
  });

  test("addDays and yearsBetween (ACT/365)", () => {
    expect(addDays("2026-11-25", 7)).toBe("2026-12-02");
    expect(yearsBetween("2026-11-25", "2027-11-25")).toBe(1);
  });

  test("a malformed date throws", () => {
    expect(() => daysBetween("25/11/2026", "2026-11-25")).toThrow(/Not a date/);
  });
});
