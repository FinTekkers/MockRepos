/**
 * MockRepos credit-spread: copied from yield-curve/web/src/lib/curve/ unchanged.
 *
 * Display helpers and chart axis ticks. */

/** 0.046062 → "4.606%" */
export const formatPct = (rate: number | undefined, dp = 3) =>
  rate === undefined || !Number.isFinite(rate) ? "—" : `${(rate * 100).toFixed(dp)}%`;

/** −19.04 → "−19.0", 3.2 → "+3.2" (basis points). */
export const formatBp = (bp: number | undefined) =>
  bp === undefined || !Number.isFinite(bp)
    ? "—"
    : `${bp > 0 ? "+" : bp < 0 ? "−" : ""}${Math.abs(bp).toFixed(1)}`;

export const formatPrice = (p: number, dp = 6) => p.toFixed(dp).replace(/0{1,3}$/, "");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-25" → "25 Nov 2026" */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Coupon in percent as Treasuries quote it: 4.625 → "4 5/8", 0 → "—". */
export function formatCoupon(c: number): string {
  if (!c) return "—";
  const whole = Math.floor(c);
  const eighths = Math.round((c - whole) * 8);
  if (eighths === 0) return `${whole}`;
  if (eighths === 8) return `${whole + 1}`;
  const g = eighths % 4 === 0 ? 4 : eighths % 2 === 0 ? 2 : 1;
  return `${whole} ${eighths / g}/${8 / g}`;
}

/** Round axis ticks covering [lo, hi]: steps of 1, 2, 2.5 or 5 × 10ⁿ. */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  const last = Math.ceil(hi / step - 1e-9);
  for (let k = Math.floor(lo / step + 1e-9); k <= last; k++) out.push(k * step);
  return out;
}
