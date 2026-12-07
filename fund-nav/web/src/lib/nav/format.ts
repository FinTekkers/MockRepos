// Display formatting for the page (adapted from portfolio-performance).
// Values arrive as decimal strings; Number() here is for display only.
const usd = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const u3 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** "1234567.8" -> "1,234,567.80"; negatives with a minus sign. */
export const money = (x: string | number): string => {
  const v = Number(x);
  return `${v < 0 ? "−" : ""}${usd.format(Math.abs(v))}`;
};
export const unitsFmt = (x: string | number): string => {
  const v = Number(x);
  return `${v < 0 ? "−" : ""}${u3.format(Math.abs(v))}`;
};
export function pct(x: number | undefined, digits = 2): string {
  if (x === undefined || !Number.isFinite(x)) return "—";
  const v = x * 100;
  const s = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v;
  return `${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s).toFixed(digits)}%`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-04" -> "4 Dec 2026". */
export function dateLabel(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}
/** "2026-12-04" -> "Dec 26" (axis labels). */
export const monthLabel = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`;

/** About `count` round axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}
