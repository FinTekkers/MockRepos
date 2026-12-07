/**
 * Which days a series is expected to have a price on. Dates are UTC
 * calendar dates as YYYY-MM-DD strings, so no time zone can shift a day.
 *
 *   daily     every day (BTCUSD trades at weekends)
 *   weekdays  Monday to Friday (FX spot; no holidays applied)
 *   NYSE      weekdays except NYSE holidays (SPY)
 *   SIFMA     weekdays except SIFMA-recommended bond market holidays, which
 *             FedInvest follows (it adds Columbus Day and Veterans Day to
 *             the NYSE list)
 *
 * The holiday lists come from data/calendars.json (hand-written).
 * Extend here: half days, an FX calendar per currency pair (see
 * fx-forwards/), and holidays from a reference data service.
 */
import type { CalendarName, Holidays } from "./types";

const DAY_MS = 86_400_000;

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isExpected(date: string, calendar: CalendarName, holidays: Holidays): boolean {
  if (calendar === "daily") return true;
  const wd = weekday(date);
  if (wd === 0 || wd === 6) return false;
  if (calendar === "weekdays") return true;
  return !(holidays[calendar] ?? []).includes(date);
}

/** Every expected day from `from` to `to`, both included. */
export function expectedDays(from: string, to: string, calendar: CalendarName, holidays: Holidays): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isExpected(d, calendar, holidays)) days.push(d);
  return days;
}
