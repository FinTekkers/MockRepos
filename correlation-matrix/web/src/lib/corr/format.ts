// Display helpers for the page.

/** "2026-12-04" → "4 Dec 2026". */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** A correlation to two decimals with a real minus sign; "—" for none. */
export const corr = (r: number | undefined): string =>
  r !== undefined && Number.isFinite(r) ? r.toFixed(2).replace("-", "−") : "—";
