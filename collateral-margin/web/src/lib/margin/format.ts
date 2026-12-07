/** Display helpers. Amounts arrive as decimal strings; Number() is used only to format them. */

/** "1234567.8" -> "1,234,567.80"; negatives as "(1,234.00)". */
export function formatMoney(x: string, parens = true): string {
  const n = Number(x);
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? (parens ? `(${s})` : `−${s}`) : s;
}

/** A change: "+1,234.00", "−1,234.00", "0.00". */
export function formatDelta(x: string): string {
  const n = Number(x);
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatMoney(String(Math.abs(n)))}`;
}

/** "0.02" -> "2.0%" */
export const formatHaircut = (h: string) => `${(Number(h) * 100).toFixed(1)}%`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-25" -> "25 Nov 2026" */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Coupon in percent as Treasuries quote it: 4.625 -> "4 5/8", 0 -> "—". */
export function formatCoupon(c: number): string {
  if (!c) return "—";
  const whole = Math.floor(c);
  const eighths = Math.round((c - whole) * 8);
  if (eighths === 0) return `${whole}`;
  if (eighths === 8) return `${whole + 1}`;
  const g = eighths % 4 === 0 ? 4 : eighths % 2 === 0 ? 2 : 1;
  return `${whole} ${eighths / g}/${8 / g}`;
}

/** A call or return as a signed label: "Call 3,010,000.00", "Return 4,400,000.00", "None". */
export function actionLabel(action: "call" | "return" | "none", amount: string): string {
  return action === "none" ? "None" : `${action === "call" ? "Call" : "Return"} ${formatMoney(amount)}`;
}
