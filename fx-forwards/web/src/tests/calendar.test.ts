/**
 * Value dates on the shipped holiday calendars (data/holidays/): spot with
 * holiday rolls and the USD rule, T+1 for USD/CAD, forward tenors with
 * modified following and the end-of-month rule. Dates checked by hand
 * against a calendar for 2026.
 */
import { describe, expect, test } from "vitest";
import {
  Calendars,
  addMonths,
  forwardDate,
  goodValueDay,
  modifiedFollowing,
  spotDate,
  tenorDates,
} from "$lib/fx/calendar";
import { readHolidays } from "$lib/server/fx";
import { TENORS } from "$lib/fx/types";

const cals = new Calendars(readHolidays());
const weekdays = (d: string) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());

describe("spotDate", () => {
  test("EUR/USD, Fri 9 Oct 2026: T+1 may be a USD holiday (Columbus Day), spot Tue 13 Oct", () => {
    expect(spotDate("2026-10-09", "EUR", "USD", cals)).toEqual({ date: "2026-10-13", skipped: [] });
  });

  test("USD rule: EUR/USD, Thu 8 Oct: T+2 is Columbus Day, so spot rolls to Tue 13 Oct", () => {
    const s = spotDate("2026-10-08", "EUR", "USD", cals);
    expect(s.date).toBe("2026-10-13");
    expect(s.skipped).toEqual([{ date: "2026-10-12", currency: "USD", name: "Columbus Day" }]);
  });

  test("USD rule applies to crosses: EUR/GBP, Thu 8 Oct also settles Tue 13 Oct", () => {
    expect(spotDate("2026-10-08", "EUR", "GBP", cals).date).toBe("2026-10-13");
  });

  test("a non-USD holiday on T+1 stops the count: USD/JPY, Fri 9 Oct (Sports Day 12 Oct) → Wed 14 Oct", () => {
    const s = spotDate("2026-10-09", "USD", "JPY", cals);
    expect(s.date).toBe("2026-10-14");
    expect(s.skipped).toEqual([{ date: "2026-10-12", currency: "JPY", name: "Sports Day" }]);
  });

  test("GBP/USD over Easter: Thu 2 Apr 2026 → Wed 8 Apr (Good Friday, Easter Monday)", () => {
    const s = spotDate("2026-04-02", "GBP", "USD", cals);
    expect(s.date).toBe("2026-04-08");
    expect(s.skipped.map((x) => x.name)).toEqual(["Good Friday", "Easter Monday"]);
  });

  test("USD/JPY over Silver Week: Fri 18 Sep 2026 → Fri 25 Sep", () => {
    expect(spotDate("2026-09-18", "USD", "JPY", cals).date).toBe("2026-09-25");
  });

  test("USD/CAD is T+1: Thu 8 Oct → Fri 9 Oct; Fri 9 Oct → Tue 13 Oct (both closed Mon)", () => {
    expect(spotDate("2026-10-08", "USD", "CAD", cals).date).toBe("2026-10-09");
    expect(spotDate("2026-10-09", "CAD", "USD", cals).date).toBe("2026-10-13");
  });

  test("an ordinary week: EUR/USD Mon 5 Oct → Wed 7 Oct", () => {
    expect(spotDate("2026-10-05", "EUR", "USD", cals).date).toBe("2026-10-07");
  });
});

describe("dates and rolls", () => {
  test("addMonths clamps to the month's length", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-10-13", 12)).toBe("2027-10-13");
  });

  test("modified following rolls forward, but back when that changes month", () => {
    expect(modifiedFollowing("2026-11-29", weekdays)).toBe("2026-11-30");
    expect(modifiedFollowing("2026-05-30", weekdays)).toBe("2026-05-29");
    expect(modifiedFollowing("2026-05-27", weekdays)).toBe("2026-05-27");
  });

  test("end-of-month rule: spot on the last good day → the last good day of the target month", () => {
    // Fri 30 Jan 2026 is January's last weekday; 2M lands on 31 Mar, not 30 Mar.
    expect(forwardDate("2026-01-30", "2M", weekdays).date).toBe("2026-03-31");
    expect(forwardDate("2026-01-30", "1M", weekdays).date).toBe("2026-02-27");
    // Not month end: plain date, clamped, then modified following.
    expect(forwardDate("2026-01-29", "2M", weekdays).date).toBe("2026-03-30");
    expect(forwardDate("2026-01-29", "1M", weekdays).date).toBe("2026-02-27");
  });

  test("EUR/USD spot Fri 30 Oct 2026 (month end): 1M 30 Nov, 3M Fri 29 Jan 2027", () => {
    const good = goodValueDay(cals, "EUR", "USD");
    expect(forwardDate("2026-10-30", "1M", good).date).toBe("2026-11-30");
    expect(forwardDate("2026-10-30", "3M", good).date).toBe("2027-01-29");
  });

  test("modified following on a real holiday: GBP/USD spot 30 Jul 2026 + 1M → Fri 28 Aug", () => {
    // 30 Aug is a Sunday; Mon 31 Aug is the London summer bank holiday;
    // 1 Sep is next month, so the date rolls back.
    const good = goodValueDay(cals, "GBP", "USD");
    expect(forwardDate("2026-07-30", "1M", good)).toEqual({ date: "2026-08-28", unadjusted: "2026-08-30" });
  });

  test("1W is spot + 7 days, rolled", () => {
    const good = goodValueDay(cals, "EUR", "USD");
    expect(forwardDate("2026-10-13", "1W", good).date).toBe("2026-10-20");
    // Spot Mon 5 Oct + 7 = Columbus Day → Tue 13 Oct.
    expect(forwardDate("2026-10-05", "1W", good).date).toBe("2026-10-13");
  });

  test("tenorDates: ON is today, TN tomorrow, none when tomorrow is spot", () => {
    const good = goodValueDay(cals, "EUR", "USD");
    const ordinary = tenorDates("2026-10-05", "2026-10-07", TENORS, good);
    expect(ordinary.slice(0, 3).map((d) => d.date)).toEqual(["2026-10-05", "2026-10-06", "2026-10-14"]);
    // Fri 9 Oct: Mon 12 is a USD holiday, so tomorrow (13 Oct) is spot: no TN.
    const friday = tenorDates("2026-10-09", "2026-10-13", TENORS, good);
    expect(friday.map((d) => [d.tenor, d.date])).toEqual([
      ["ON", "2026-10-09"],
      ["TN", null],
      ["1W", "2026-10-20"],
      ["1M", "2026-11-13"],
      ["2M", "2026-12-14"],
      ["3M", "2027-01-13"],
      ["6M", "2027-04-13"],
      ["1Y", "2027-10-13"],
    ]);
  });

  test("a weekend trade date has no ON", () => {
    const good = goodValueDay(cals, "EUR", "USD");
    expect(tenorDates("2026-10-10", "2026-10-14", TENORS, good)[0].date).toBeNull();
  });
});
