// Calendar dates. Loans deal in dates, not times: every DateTime here is
// midnight UTC, and JSON carries them as "YYYY-MM-DD".
import { DateTime } from "luxon";
import { LoanError } from "./errors.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Parses "YYYY-MM-DD" strictly; throws a 400 LoanError naming the field otherwise. */
export function parseDate(value: unknown, field: string): DateTime {
  if (typeof value !== "string" || !ISO_DATE.test(value)) {
    throw new LoanError(400, `${field} must be a date as YYYY-MM-DD`);
  }
  const d = DateTime.fromISO(value, { zone: "utc" });
  if (!d.isValid) throw new LoanError(400, `${field} is not a real date: ${value}`);
  return d;
}

export function iso(d: DateTime): string {
  return d.toISODate() as string;
}

/**
 * The date `months` months after start. luxon keeps the day of month and
 * clamps to the month's last day (Jan 31 + 1 month = Feb 28), so payment k
 * is always computed from the first payment date, never from the previous
 * payment, and a 31st-of-month loan does not drift to the 28th.
 */
export function addMonths(start: DateTime, months: number): DateTime {
  return start.plus({ months });
}
