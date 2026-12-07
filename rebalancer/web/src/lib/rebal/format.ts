// Display formatting for the page (money, pct and dateLabel from
// portfolio-performance's format.ts).
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export const money = (x: number): string => usd.format(Math.abs(x) < 0.005 ? 0 : x);
export const shares = (x: number): string => whole.format(x);

/** A weight as a percentage, unsigned: 0.1234 → "12.34%". */
export function weight(x: number | undefined, digits = 2): string {
  if (x === undefined || !Number.isFinite(x)) return "—";
  return `${(Math.abs(x) < 0.5 * 10 ** -(digits + 2) ? 0 : x * 100).toFixed(digits)}%`;
}

/** A signed change in percent or weight points: +1.23, −0.40; "—" for none. */
export function signed(x: number | undefined, digits = 2, unit = "%"): string {
  if (x === undefined || Number.isNaN(x)) return "—";
  if (!Number.isFinite(x)) return x > 0 ? "new" : "—";
  const v = x * 100;
  const s = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v;
  return `${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s).toFixed(digits)}${unit}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-04" → "4 Dec 2026". */
export function dateLabel(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}
