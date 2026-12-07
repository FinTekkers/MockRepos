/**
 * US Treasury prices in 32nds, as dealers quote them, to exact decimals.
 *
 *   "99-16"   99 + 16/32         = 99.5
 *   "99-16+"  99 + 16.5/32       = 99.515625   (+ is half a 32nd)
 *   "99-162"  99 + (16 + 2/8)/32 = 99.5078125  (a third digit is eighths of a 32nd)
 *   "99-164"  the same as "99-16+"
 *   "100-00"  100
 *
 * The result is exact: every such price is a whole number of 256ths, and
 * n/256 always has a finite decimal expansion (at most 8 places), so it is
 * built with integer arithmetic and returned as a decimal string. Negative
 * prices, more than 31 32nds and eighths above 7 are rejected.
 *
 * Extend here: quarters written as "99-16¼" / "99-16 1/4", 64ths, and the
 * reverse for a vendor that expects 32nds back.
 */
export class ThirtySecondsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ThirtySecondsError";
  }
}

const PATTERN = /^(\d{1,3})-(\d{2})([0-7+])?$/;

/** The price as a whole number of 256ths of a point. */
export function to256ths(quote: string): bigint {
  const m = PATTERN.exec(quote.trim());
  if (!m) throw new ThirtySecondsError(`"${quote}" is not a price in 32nds (e.g. 99-16, 99-16+, 99-162)`);
  const handle = BigInt(m[1]);
  const ticks = BigInt(m[2]);
  if (ticks > 31n) throw new ThirtySecondsError(`"${quote}": ${m[2]} is not a number of 32nds (00 to 31)`);
  const eighths = m[3] === undefined ? 0n : m[3] === "+" ? 4n : BigInt(m[3]);
  return handle * 256n + ticks * 8n + eighths;
}

/** n / 256 as an exact decimal string, trailing zeros removed ("99.5"). */
export function from256ths(n: bigint): string {
  const whole = n / 256n;
  const rest = n % 256n;
  if (rest === 0n) return whole.toString();
  // rest/256 = rest × 390625 / 10^8.
  const frac = (rest * 390625n).toString().padStart(8, "0").replace(/0+$/, "");
  return `${whole}.${frac}`;
}

/** "99-16+" → "99.515625". */
export function thirtySecondsToDecimal(quote: string): string {
  return from256ths(to256ths(quote));
}

/** A decimal back to 32nds when it is a whole number of 256ths ("99.515625" →
 * "99-16+"), else null. A trailing eighth of 4 is written "+". */
export function decimalToThirtySeconds(decimal: string): string | null {
  const m = /^(\d+)(?:\.(\d{1,8}))?$/.exec(decimal);
  if (!m) return null;
  const scaled = BigInt(m[1]) * 100_000_000n + BigInt((m[2] ?? "").padEnd(8, "0"));
  if ((scaled * 256n) % 100_000_000n !== 0n) return null;
  const n = (scaled * 256n) / 100_000_000n;
  const ticks = (n % 256n) / 8n;
  const eighths = n % 8n;
  return `${n / 256n}-${ticks.toString().padStart(2, "0")}${eighths === 0n ? "" : eighths === 4n ? "+" : eighths}`;
}
