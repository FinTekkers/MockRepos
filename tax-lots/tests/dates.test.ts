import { describe, expect, test } from "vitest";
import { addDays, daysBetween, isLongTerm, parseDate } from "../src/dates.js";

describe("dates", () => {
  test("long term only after the one-year anniversary", () => {
    expect(isLongTerm("2024-01-10", "2025-01-10")).toBe(false);
    expect(isLongTerm("2024-01-10", "2025-01-11")).toBe(true);
  });
  test("29 February: anniversary is 28 February", () => {
    expect(isLongTerm("2024-02-29", "2025-02-28")).toBe(false);
    expect(isLongTerm("2024-02-29", "2025-03-01")).toBe(true);
  });
  test("addDays and daysBetween cross month and year ends", () => {
    expect(addDays("2025-12-15", 30)).toBe("2026-01-14");
    expect(addDays("2024-03-01", -30)).toBe("2024-01-31");
    expect(daysBetween("2025-08-01", "2025-08-20")).toBe(19);
  });
  test("parseDate is strict", () => {
    expect(parseDate("2025-02-28", "d")).toBe("2025-02-28");
    expect(() => parseDate("2025-02-30", "d")).toThrow(/not a real date/);
    expect(() => parseDate("25-2-1", "d")).toThrow(/YYYY-MM-DD/);
  });
});
