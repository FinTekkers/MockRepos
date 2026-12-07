/**
 * The matching key: which trader position lines up with which custodian
 * position. Plain functions, no I/O.
 *
 * Positions are keyed by security identifier, in this order:
 *   1. CUSIP, as reported;
 *   2. ISIN: a US ISIN ("US" + 9-character CUSIP + check digit) is turned
 *      into its CUSIP, so a custodian that reports ISINs still matches a
 *      book keyed by CUSIP; any other ISIN is used as is;
 *   3. the ledger's security uuid (SECURITY_ID), when there is no CUSIP or
 *      ISIN (e.g. cash).
 *
 * Custodians often use a different identifier from the trading system
 * (ISIN, SEDOL, their own security number). Extend here: add a mapping
 * (e.g. a SEDOL → CUSIP table, or a Security.Search lookup) in keyOf, and
 * a test in web/src/tests/recon-key.test.ts.
 */

export type KeySource = "CUSIP" | "ISIN" | "SECURITY_ID" | "NONE";

/** What a position says about its security. */
export interface SecurityRef {
  /** IdentifierTypeProto name, e.g. "CUSIP", "ISIN", "CASH". */
  identifierType: string | null;
  identifierValue: string | null;
  /** The ledger's security uuid, if grouped by SECURITY_ID. */
  securityId: string | null;
}

export interface Key {
  /** The value both sides are joined on, e.g. "CUSIP 912797VJ3". */
  key: string;
  /** Which identifier the key came from. */
  source: KeySource;
}

/** The ISIN check digit (Luhn over the digits, letters as 10..35). */
export function isinCheckDigit(body: string): number {
  const digits = body
    .toUpperCase()
    .split("")
    .map((c) => (/[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55)))
    .join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

/** "912797VJ3" → "US912797VJ39". */
export function cusipToIsin(cusip: string): string {
  const body = `US${cusip.toUpperCase()}`;
  return `${body}${isinCheckDigit(body)}`;
}

/** The CUSIP inside a valid US ISIN, else null. */
export function isinToCusip(isin: string): string | null {
  const v = isin.trim().toUpperCase();
  if (!/^US[0-9A-Z]{9}[0-9]$/.test(v)) return null;
  return isinCheckDigit(v.slice(0, 11)) === Number(v[11]) ? v.slice(2, 11) : null;
}

/** The matching key for one position (see the rules above). */
export function keyOf(ref: SecurityRef): Key {
  const type = ref.identifierType?.toUpperCase() ?? null;
  const value = ref.identifierValue?.trim().toUpperCase() || null;
  if (type === "CUSIP" && value) return { key: `CUSIP ${value}`, source: "CUSIP" };
  if (type === "ISIN" && value) {
    const cusip = isinToCusip(value);
    return cusip
      ? { key: `CUSIP ${cusip}`, source: "ISIN" }
      : { key: `ISIN ${value}`, source: "ISIN" };
  }
  if (ref.securityId) return { key: `SECURITY_ID ${ref.securityId}`, source: "SECURITY_ID" };
  if (type && value) return { key: `${type} ${value}`, source: "NONE" };
  return { key: "UNKNOWN", source: "NONE" };
}
