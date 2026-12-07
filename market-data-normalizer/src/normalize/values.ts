/** Small helpers the format parsers share. */
import { parseDecimalString } from "../../shared/ledger.js";

export class RowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RowError";
  }
}

/** A positive decimal as the vendor wrote it, trimmed; undefined for an
 * empty cell (no value sent). Zero, negatives and non-numbers are errors:
 * a vendor's 0 is never taken as a price. */
export function positiveDecimal(field: string, raw: string | number | null | undefined): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const text = typeof raw === "number" ? String(raw) : raw.trim();
  if (text === "") return undefined;
  let d;
  try {
    d = parseDecimalString(text);
  } catch {
    throw new RowError(`${field} "${text}" is not a decimal number`);
  }
  if (d.unscaled <= 0n) throw new RowError(`${field} ${text} is not a price (zero or negative); leave it empty when there is none`);
  return text;
}
