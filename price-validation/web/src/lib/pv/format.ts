/** Display helpers for the page. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-27" → "27 Nov 2026". */
export function dateLabel(date: string | undefined): string {
  if (!date) return "—";
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function value(v: number | null | undefined): string {
  return v === null || v === undefined ? "—" : String(Number(v.toPrecision(10)));
}
