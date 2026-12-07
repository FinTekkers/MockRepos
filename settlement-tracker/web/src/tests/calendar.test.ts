// The US settlement calendar (calendar.ts, copied from trade-blotter/),
// against the Federal Reserve's published holiday schedule, typed in by hand.
import { describe, expect, test } from "vitest";
import { addBusinessDays, businessDaysBetween, isBusinessDay, isIsoDate, usHolidays } from "$lib/settlement/calendar";

describe("usHolidays", () => {
  test("2026 matches the Fed's schedule (4 July is a Saturday: no weekday holiday)", () => {
    expect(usHolidays(2026)).toEqual([
      "2026-01-01",
      "2026-01-19",
      "2026-02-16",
      "2026-05-25",
      "2026-06-19",
      "2026-09-07",
      "2026-10-12",
      "2026-11-11",
      "2026-11-26",
      "2026-12-25",
    ]);
  });

  test("2027: Independence Day on a Sunday moves to Monday 5 July; Christmas on a Saturday is not moved", () => {
    const h = usHolidays(2027);
    expect(h).toContain("2027-07-05");
    expect(h).toContain("2027-01-18");
    expect(h).toContain("2027-11-25");
    expect(h).not.toContain("2027-12-24");
    expect(h).toHaveLength(9); // Juneteenth (Sat) and Christmas (Sat) fall away
  });
});

describe("business days", () => {
  test("weekends and holidays are not business days", () => {
    expect(isBusinessDay("2026-12-05")).toBe(false); // Saturday
    expect(isBusinessDay("2026-11-26")).toBe(false); // Thanksgiving
    expect(isBusinessDay("2026-11-27")).toBe(true); // the Friday after
  });

  test("addBusinessDays skips weekends and holidays; 0 rolls forward", () => {
    expect(addBusinessDays("2026-11-25", 1)).toBe("2026-11-27");
    expect(addBusinessDays("2026-11-25", 2)).toBe("2026-11-30");
    expect(addBusinessDays("2026-12-04", 1)).toBe("2026-12-07");
    expect(addBusinessDays("2026-12-24", 2)).toBe("2026-12-29");
    expect(addBusinessDays("2026-12-05", 0)).toBe("2026-12-07");
  });

  test("businessDaysBetween counts days after `from` up to `to`", () => {
    expect(businessDaysBetween("2026-11-25", "2026-11-30")).toBe(2);
    expect(businessDaysBetween("2026-11-30", "2026-11-25")).toBe(-2);
    expect(businessDaysBetween("2026-12-07", "2026-12-07")).toBe(0);
  });

  test("isIsoDate accepts only real days", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("12/07/2026")).toBe(false);
  });
});
