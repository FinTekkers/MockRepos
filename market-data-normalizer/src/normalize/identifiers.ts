/**
 * Identifier mapping: a vendor's CUSIP, ISIN or ticker to one security in
 * data/identifiers.json, and from there to the FinTekkers identifiers (and
 * security uuid, where known) that go on the PriceProto.
 *
 * Also the check digits: a CUSIP's ninth character and an ISIN's twelfth
 * (Luhn over the letters-as-numbers expansion). A value with a bad check
 * digit is reported as such rather than looked up, so a typo is not
 * mistaken for an unknown security.
 *
 * Extend here: look the security up with Security.Search by identifier
 * instead of a file (ledger-service holds CUSIPs and tickers), FIGI and
 * SEDOL, and vendor-specific symbols ("T 4 3/8 11/30/28", "SPY US Equity").
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type IdType = "CUSIP" | "ISIN" | "TICKER";

export interface SecurityRef {
  name: string;
  cusip: string | null;
  isin: string | null;
  ticker: string | null;
  assetClass: string;
  /** How the price is quoted: percent of par (bonds) or a currency amount. */
  priceType: "PERCENTAGE" | "ABSOLUTE";
  /** The FinTekkers security uuid, when known. */
  fintekkersUuid: string | null;
}

export interface IdentifierFile {
  note: string;
  securities: SecurityRef[];
}

export function loadIdentifiers(dir: string): IdentifierFile {
  return JSON.parse(readFileSync(join(dir, "identifiers.json"), "utf8")) as IdentifierFile;
}

/** A character's value in the check-digit schemes: 0–9, A=10 … Z=35. */
const charValue = (c: string): number => (/[0-9]/.test(c) ? Number(c) : c.charCodeAt(0) - 55);

/** The CUSIP check digit for its first 8 characters ("*", "@", "#" = 36, 37, 38). */
export function cusipCheckDigit(first8: string): number {
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const c = first8[i];
    let v = c === "*" ? 36 : c === "@" ? 37 : c === "#" ? 38 : charValue(c);
    if (i % 2 === 1) v *= 2;
    sum += Math.floor(v / 10) + (v % 10);
  }
  return (10 - (sum % 10)) % 10;
}

/** The ISIN check digit for its first 11 characters (letters expanded, then Luhn). */
export function isinCheckDigit(first11: string): number {
  const digits = [...first11].map((c) => String(charValue(c))).join("");
  let sum = 0;
  // Double every other digit starting from the rightmost.
  for (let i = digits.length - 1, double = true; i >= 0; i--, double = !double) {
    let v = Number(digits[i]);
    if (double) {
      v *= 2;
      if (v > 9) v -= 9;
    }
    sum += v;
  }
  return (10 - (sum % 10)) % 10;
}

/** Why the value is not a well-formed identifier of the type, or null when it is. */
export function identifierProblem(type: IdType, value: string): string | null {
  if (type === "CUSIP") {
    if (!/^[0-9A-Z*@#]{8}[0-9]$/.test(value)) return `"${value}" is not a CUSIP (9 characters)`;
    const want = cusipCheckDigit(value.slice(0, 8));
    return Number(value[8]) === want ? null : `CUSIP "${value}" has check digit ${value[8]}, expected ${want}`;
  }
  if (type === "ISIN") {
    if (!/^[A-Z]{2}[0-9A-Z]{9}[0-9]$/.test(value)) return `"${value}" is not an ISIN (12 characters)`;
    const want = isinCheckDigit(value.slice(0, 11));
    return Number(value[11]) === want ? null : `ISIN "${value}" has check digit ${value[11]}, expected ${want}`;
  }
  return value.trim() === "" ? "empty ticker" : null;
}

export type Lookup = { ok: true; security: SecurityRef } | { ok: false; reason: string };

export function createLookup(file: IdentifierFile): (type: IdType, value: string) => Lookup {
  const key = (t: IdType, v: string) => `${t}:${v}`;
  const index = new Map<string, SecurityRef>();
  for (const s of file.securities) {
    if (s.cusip) index.set(key("CUSIP", s.cusip), s);
    if (s.isin) index.set(key("ISIN", s.isin), s);
    if (s.ticker) index.set(key("TICKER", s.ticker), s);
  }
  return (type, raw) => {
    const value = raw.trim().toUpperCase();
    const problem = identifierProblem(type, value);
    if (problem) return { ok: false, reason: problem };
    const security = index.get(key(type, value));
    return security ? { ok: true, security } : { ok: false, reason: `${type} ${value} is not in data/identifiers.json` };
  };
}
