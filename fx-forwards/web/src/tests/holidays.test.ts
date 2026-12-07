/**
 * The shipped holiday lists (data/holidays/) are exactly what
 * scripts/holidays.ts builds from its rules, and the rules give the
 * published dates for a sample of tricky days.
 */
import { describe, expect, test } from "vitest";
import { buildCalendar, easter, equinox, RULES } from "../../../scripts/holidays";
import { readHolidays } from "$lib/server/fx";
import { CURRENCIES, type Currency } from "$lib/fx/types";

const shipped = readHolidays();
const has = (c: Currency, d: string) => shipped[c].holidays.some((h) => h.date === d);

describe("data/holidays", () => {
  test("every currency has a list for 2025-2027, equal to the generator's output", () => {
    for (const c of CURRENCIES) {
      expect(Object.keys(RULES)).toContain(c);
      expect(shipped[c]).toEqual(buildCalendar(c));
      expect([shipped[c].from, shipped[c].to]).toEqual([2025, 2027]);
    }
  });

  test("only weekdays, sorted, no duplicates", () => {
    for (const c of CURRENCIES) {
      const dates = shipped[c].holidays.map((h) => h.date);
      expect([...dates].sort()).toEqual(dates);
      expect(new Set(dates).size).toBe(dates.length);
      for (const d of dates) expect([0, 6]).not.toContain(new Date(`${d}T00:00:00Z`).getUTCDay());
    }
  });
});

describe("rules", () => {
  test("Easter Sunday 2025-2027 and the Japanese equinoxes", () => {
    expect([2025, 2026, 2027].map(easter)).toEqual(["2025-04-20", "2026-04-05", "2027-03-28"]);
    expect([2025, 2026, 2027].map((y) => equinox(y, false))).toEqual(["2025-03-20", "2026-03-20", "2027-03-21"]);
    expect([2025, 2026, 2027].map((y) => equinox(y, true))).toEqual(["2025-09-23", "2026-09-23", "2027-09-23"]);
  });

  test("USD: Fed rules (Saturday holidays not moved, Sunday → Monday)", () => {
    expect(has("USD", "2026-07-03")).toBe(false); // 4 Jul 2026 is a Saturday
    expect(has("USD", "2027-07-05")).toBe(true); // 4 Jul 2027 is a Sunday
    expect(has("USD", "2026-10-12")).toBe(true); // Columbus Day
    expect(has("USD", "2026-11-26")).toBe(true); // Thanksgiving
    expect(has("USD", "2027-12-24")).toBe(false); // Christmas 2027 is a Saturday
  });

  test("EUR: TARGET closes on Good Friday, Easter Monday, 1 May, 25-26 Dec only", () => {
    expect(shipped.EUR.holidays.filter((h) => h.date.startsWith("2026")).map((h) => h.date)).toEqual([
      "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-01", "2026-12-25",
    ]);
  });

  test("GBP: substitute days at Christmas 2026 and 2027; summer bank holiday", () => {
    expect(has("GBP", "2026-12-28")).toBe(true);
    expect(has("GBP", "2027-12-27") && has("GBP", "2027-12-28")).toBe(true);
    expect(has("GBP", "2026-08-31")).toBe(true);
  });

  test("JPY: citizens' holiday 22 Sep 2026, substitute holidays, bank days", () => {
    expect(has("JPY", "2026-09-22")).toBe(true);
    expect(has("JPY", "2026-05-06")).toBe(true); // 3 May 2026 is a Sunday
    expect(has("JPY", "2025-02-24")).toBe(true); // 23 Feb 2025 is a Sunday
    expect(has("JPY", "2027-03-22")).toBe(true); // 21 Mar 2027 is a Sunday
    expect(has("JPY", "2026-01-02") && has("JPY", "2026-12-31")).toBe(true);
  });

  test("CHF: Ascension and Whit Monday move with Easter", () => {
    expect(has("CHF", "2026-05-14") && has("CHF", "2026-05-25")).toBe(true);
    expect(has("CHF", "2027-05-06") && has("CHF", "2027-05-17")).toBe(true);
  });

  test("CAD: Victoria Day, Truth and Reconciliation, Boxing Day substitute", () => {
    expect(has("CAD", "2026-05-18") && has("CAD", "2027-05-24")).toBe(true);
    expect(has("CAD", "2026-09-30")).toBe(true);
    expect(has("CAD", "2026-12-28")).toBe(true);
  });

  test("AUD: Australia Day moves off a Sunday; Anzac Day on a weekend does not", () => {
    expect(has("AUD", "2025-01-27")).toBe(true);
    expect(has("AUD", "2026-04-27")).toBe(false);
    expect(has("AUD", "2025-04-25")).toBe(true);
  });
});
