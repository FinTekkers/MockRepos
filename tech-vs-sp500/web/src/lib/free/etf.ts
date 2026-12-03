// MockRepos: dateLabel only, from ui-service's src/lib/free/etf.ts (which
// takes it from soma.ts's weekLabel). The rest of etf.ts serves other pages.

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-10-14" → "Oct 14, 2026". */
export function dateLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}
