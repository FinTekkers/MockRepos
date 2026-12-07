// Calendar buckets for crystallisation and quarterly charging. A NAV path's
// first observation is the starting point; every later observation falls in
// the calendar month / quarter / half / year of its date, and a period ends
// at the last observation in its bucket.
import { DateTime } from "luxon";
import type { NavPoint } from "./navs.js";

export const FREQUENCIES = ["monthly", "quarterly", "semiannual", "annual"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
const MONTHS: Record<Frequency, number> = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };

export interface Bucket {
  key: string; // "2025-03", "2025-Q1", "2025-H1", "2025"
  start: string; // first calendar day of the bucket
  end: string; // last calendar day of the bucket
}

export function bucketOf(date: string, f: Frequency): Bucket {
  const d = DateTime.fromISO(date, { zone: "utc" });
  const n = MONTHS[f];
  const first = Math.floor((d.month - 1) / n) * n + 1;
  const start = DateTime.utc(d.year, first, 1);
  const end = start.plus({ months: n }).minus({ days: 1 });
  const idx = Math.floor((d.month - 1) / n) + 1;
  const key =
    f === "monthly" ? start.toFormat("yyyy-MM") : f === "quarterly" ? `${d.year}-Q${idx}` : f === "semiannual" ? `${d.year}-H${idx}` : `${d.year}`;
  return { key, start: start.toISODate() as string, end: end.toISODate() as string };
}

export interface Period {
  bucket: Bucket;
  /** The observation the period starts from (the previous period's last, or the path's first). */
  from: NavPoint;
  points: NavPoint[];
}

/** Splits navs[1..] into calendar periods; each starts from the previous period's last observation. */
export function splitPeriods(navs: NavPoint[], f: Frequency): Period[] {
  const out: Period[] = [];
  for (let i = 1; i < navs.length; i++) {
    const b = bucketOf(navs[i].date, f);
    const cur = out[out.length - 1];
    if (cur && cur.bucket.key === b.key) cur.points.push(navs[i]);
    else out.push({ bucket: b, from: cur ? cur.points[cur.points.length - 1] : navs[0], points: [navs[i]] });
  }
  return out;
}

/** The calendar day before `date`. */
export const dayBefore = (date: string): string => DateTime.fromISO(date, { zone: "utc" }).minus({ days: 1 }).toISODate() as string;
