import { describe, expect, test } from "vitest";
import {
  addDays,
  addMonths,
  businessDaysBefore,
  daysBetween,
  fedHolidays,
  isBusinessDay,
  isMonthEnd,
  nthWeekday,
} from "$lib/frn/calendar";

describe("dates", () => {
  test("addDays, daysBetween, isMonthEnd", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(daysBetween("2026-07-31", "2026-10-31")).toBe(92);
    expect(daysBetween("2026-10-31", "2027-01-31")).toBe(92);
    expect(isMonthEnd("2026-04-30")).toBe(true);
    expect(isMonthEnd("2026-04-29")).toBe(false);
  });
  test("addMonths clamps; with eom it lands on month ends", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2027-07-31", -3, true)).toBe("2027-04-30");
    expect(addMonths("2027-04-30", -3, true)).toBe("2027-01-31");
    expect(addMonths("2026-01-15", -13)).toBe("2024-12-15");
  });
});

describe("Federal Reserve holidays", () => {
  test("2026 by rule (Juneteenth Fri, Independence Day Sat not moved)", () => {
    expect(fedHolidays(2026)).toEqual([
      "2026-01-01",
      "2026-01-19",
      "2026-02-16",
      "2026-05-25",
      "2026-06-19",
      "2026-07-04",
      "2026-09-07",
      "2026-10-12",
      "2026-11-11",
      "2026-11-26",
      "2026-12-25",
    ]);
    expect(nthWeekday(2026, 11, 4, 4)).toBe("2026-11-26");
  });
  test("a Sunday holiday moves to Monday (New Year 2023, Christmas 2022)", () => {
    expect(fedHolidays(2023)[0]).toBe("2023-01-02");
    expect(fedHolidays(2022)).toContain("2022-12-26");
  });
  test("business days and counting back", () => {
    expect(isBusinessDay("2026-10-12")).toBe(false); // Columbus Day
    expect(isBusinessDay("2026-10-31")).toBe(false); // Saturday
    expect(isBusinessDay("2026-10-30")).toBe(true);
    expect(businessDaysBefore("2026-10-31", 2)).toBe("2026-10-29");
    // Tue 1 Sep 2026... Labor Day Mon 7 Sep: two business days before Tue 8 Sep are Thu 3, Fri 4.
    expect(businessDaysBefore("2026-09-08", 2)).toBe("2026-09-03");
  });
});
