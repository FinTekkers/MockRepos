/**
 * Ticks <-> dollar strings. The demo ticker trades in cents: one tick is
 * $0.01, so 10005 ticks is "100.05". Integer arithmetic only.
 *
 * Extend here: a per-instrument tick size (e.g. 1/256 for Treasuries, or a
 * tick table that widens with price).
 */
export const TICKS_PER_DOLLAR = 100;

/** 10005 -> "100.05". Half ticks (a mid) print with three decimals: 10005.5 -> "100.055". */
export function formatPrice(ticks: number): string {
  const sign = ticks < 0 ? "-" : "";
  const abs = Math.abs(ticks);
  const whole = Math.floor(abs);
  const dollars = Math.floor(whole / TICKS_PER_DOLLAR);
  const cents = String(whole % TICKS_PER_DOLLAR).padStart(2, "0");
  const half = abs - whole === 0.5 ? "5" : "";
  return `${sign}${dollars}.${cents}${half}`;
}

/**
 * "100.05" -> 10005. Accepts up to two decimals; anything else (more
 * decimals, signs, exponents, blanks, zero) returns null.
 */
export function parsePrice(text: string): number | null {
  const m = /^\s*(\d{1,7})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  const ticks = Number(m[1]) * TICKS_PER_DOLLAR + Number((m[2] ?? "").padEnd(2, "0"));
  return ticks > 0 ? ticks : null;
}
