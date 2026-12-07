/**
 * The TIPS index ratio (31 CFR 356, Appendix B):
 *
 *   Ref CPI(date in month M, day d) =
 *     CPI(M−3) + (d − 1) / days_in(M) · (CPI(M−2) − CPI(M−3))
 *   index ratio = Ref CPI(settlement) / Ref CPI(dated date)
 *
 * CPI is CPI-U NSA (BLS series CUUR0000SA0). Treasury rounds the reference
 * CPI and the index ratio to five decimals. The dated-date reference CPI is
 * on the security record (TipsExtension.base_cpi), so only the settlement
 * date's two months are read from the series.
 *
 * TREASURY_TIPS_INDEX is copied from MockRepos tips/web/src/lib/cpi.ts
 * (ui-service): BLS never published October 2025 (the 2025 federal
 * shutdown); Treasury announced 325.604 for TIPS in its place.
 *
 * Extend here: the deflation floor at maturity, or a projected index ratio
 * from an assumed inflation rate.
 */
import type { Close } from "./types";
import { daysInMonth } from "./dates";

export const TREASURY_TIPS_INDEX: Readonly<Record<string, number>> = Object.freeze({
  "2025-10": 325.604,
});

/** Round half away from zero to `dp` decimals, via the decimal string so
 * binary noise (e.g. 1.035745 stored as 1.0357449999) does not flip it. */
export function roundTo(x: number, dp: number): number {
  const a = Math.abs(Number(x.toPrecision(15)));
  return Math.sign(x) * Number(`${Math.round(Number(`${a}e${dp}`))}e-${dp}`);
}

/** CPI level by "YYYY-MM", from monthly closes stamped on the 1st. */
export function cpiByMonth(closes: Close[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of closes) out.set(c.date.slice(0, 7), c.close);
  for (const [k, v] of Object.entries(TREASURY_TIPS_INDEX)) if (!out.has(k)) out.set(k, v);
  return out;
}

const monthKey = (year: number, month: number) => {
  const t = year * 12 + (month - 1);
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};

export interface ReferenceCpi {
  value: number;
  /** The two months used, e.g. ["2026-08", "2026-09"]. */
  months: [string, string];
}

/** Ref CPI for `date`; throws if either month is missing. */
export function referenceCpi(date: string, cpi: Map<string, number>): ReferenceCpi {
  const [y, m, d] = date.split("-").map(Number);
  const k3 = monthKey(y, m - 3);
  const k2 = monthKey(y, m - 2);
  const c3 = cpi.get(k3);
  const c2 = cpi.get(k2);
  if (c3 === undefined || c2 === undefined) {
    throw new Error(`No CPI-U for ${c3 === undefined ? k3 : k2}, needed for the reference CPI on ${date}`);
  }
  const value = c3 + ((d - 1) / daysInMonth(y, m)) * (c2 - c3);
  return { value: roundTo(value, 5), months: [k3, k2] };
}

export function indexRatio(refCpi: number, baseCpi: number): number {
  if (!(baseCpi > 0)) throw new Error(`Base CPI must be positive, not ${baseCpi}`);
  return roundTo(refCpi / baseCpi, 5);
}
