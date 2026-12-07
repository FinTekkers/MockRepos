/**
 * Timezone normalisation: a vendor's local date and time, in a named IANA
 * zone, to an instant in UTC. luxon does the zone rules (DST included).
 *
 * A local time that does not exist (the hour skipped when clocks go
 * forward) is rejected rather than shifted, and so is one in the repeated
 * hour when clocks go back, which names two instants: picking one would be
 * a guess. ISO 8601 strings with an offset or Z are taken as written;
 * without one, the file's zone applies.
 *
 * Extend here: a per-vendor default zone, exchange-local closes ("the
 * close" for a ticker means its exchange's close time), and a per-vendor
 * rule for the repeated hour when the vendor documents one.
 */
import { DateTime } from "luxon";

export class TimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeError";
  }
}

const iso = (dt: DateTime) => dt.toUTC().toISO({ suppressMilliseconds: true })!;

/** "2026-12-04" + "16:59:30" in "America/New_York" → "2026-12-04T21:59:30Z". */
export function localToUtc(date: string, time: string, zone: string): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!d) throw new TimeError(`"${date}" is not a date (YYYY-MM-DD)`);
  if (!t) throw new TimeError(`"${time}" is not a time (HH:MM or HH:MM:SS)`);
  const parts = {
    year: +d[1],
    month: +d[2],
    day: +d[3],
    hour: +t[1],
    minute: +t[2],
    second: +(t[3] ?? 0),
  };
  const dt = DateTime.fromObject(parts, { zone });
  if (!dt.isValid) {
    throw new TimeError(
      dt.invalidReason === "unsupported zone" ? `unknown time zone "${zone}"` : `${date} ${time} is not a valid date and time`,
    );
  }
  // luxon moves a time in a spring-forward gap; refuse instead.
  if (dt.hour !== parts.hour || dt.minute !== parts.minute || dt.day !== parts.day) {
    throw new TimeError(`${date} ${time} does not exist in ${zone} (clocks went forward)`);
  }
  if (dt.getPossibleOffsets().length > 1) {
    throw new TimeError(`${date} ${time} happens twice in ${zone} (clocks went back): send a UTC offset`);
  }
  return iso(dt);
}

/** An ISO 8601 date-time: with an offset or Z as written, else in `zone`
 * (null: no zone to read it in, rejected). */
export function isoToUtc(text: string, zone: string | null): { utc: string; zone: string } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)(Z|[+-]\d{2}:\d{2})?$/.exec(text);
  if (!m) throw new TimeError(`"${text}" is not an ISO 8601 date-time`);
  if (m[3]) {
    const dt = DateTime.fromISO(text, { setZone: true });
    if (!dt.isValid) throw new TimeError(`"${text}" is not a valid date-time`);
    return { utc: iso(dt), zone: m[3] === "Z" ? "UTC" : `UTC${m[3]}` };
  }
  if (!zone) throw new TimeError(`"${text}" has no UTC offset and the file names no timeZone`);
  return { utc: localToUtc(m[1], m[2], zone), zone };
}

/** Hours from `from` to `to` (ISO instants). */
export function hoursBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 3_600_000;
}
