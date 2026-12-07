// Calendar dates. Repos deal in dates, not times: every DateTime here is
// midnight UTC, and JSON carries them as "YYYY-MM-DD". Day counts come from
// @fintekkers/ledger-models (shared/ledger.ts). No holiday calendar: dates
// are taken as given (see "Extend here" in src/repo.ts).
import { DateTime } from "luxon";
import { DayCountConventionProto, dayCount } from "../shared/ledger.js";
import { RepoError } from "./errors.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Parses "YYYY-MM-DD" strictly; throws a 400 RepoError naming the field otherwise. */
export function parseDate(value: unknown, field: string): DateTime {
  if (typeof value !== "string" || !ISO_DATE.test(value)) {
    throw new RepoError(400, `${field} must be a date as YYYY-MM-DD`);
  }
  const d = DateTime.fromISO(value, { zone: "utc" });
  if (!d.isValid) throw new RepoError(400, `${field} is not a real date: ${value}`);
  return d;
}

export function iso(d: DateTime): string {
  return d.toISODate() as string;
}

/** Actual days from start (excluded) to end (included): ledger-models' ACT/360 day count. */
export function actualDays(start: DateTime, end: DateTime): number {
  return dayCount(DayCountConventionProto.ACT_360, start, end);
}

export function isMonthEnd(d: DateTime): boolean {
  return d.day === d.daysInMonth;
}

/**
 * `d` moved by `months`. luxon clamps the day to the target month's length
 * (31 Aug - 6 months = 28/29 Feb). With `endOfMonth`, the result is always
 * the target month's last day: the Treasury rule for a security maturing on
 * a month end (28 Feb + 6 months = 31 Aug).
 */
export function addMonths(d: DateTime, months: number, endOfMonth = false): DateTime {
  const moved = d.plus({ months });
  return endOfMonth ? moved.endOf("month").startOf("day") : moved;
}
