// Display helpers for the page.

/** "2026-12-04" → "4 Dec 2026". */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** A decimal as a percentage with a real minus sign; "—" for none. */
export const pct = (x: number | undefined | null, dp = 1): string =>
  x !== undefined && x !== null && Number.isFinite(x) ? `${(x * 100).toFixed(dp).replace("-", "−")}%` : "—";

/** A ratio to two decimals with a real minus sign; "—" for none. */
export const ratio = (x: number | undefined | null): string =>
  x !== undefined && x !== null && Number.isFinite(x) ? x.toFixed(2).replace("-", "−") : "—";
