// MockRepos: ui-service's src/lib/free/soma.ts trimmed to weekLabel, the
// one function the ETF page uses (through dateLabel in ./etf), and its
// MONTHS table. Both are unchanged.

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
export function weekLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}
