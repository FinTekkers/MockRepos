/** Shared types: what a format parser produces and the normaliser reads. */
import type { IdType } from "./identifiers.js";

/** A value the vendor sent that the PriceProto does not carry, and why. */
export interface UnusedField {
  field: string;
  value: string;
  reason: string;
}

/** One quote row, parsed but not yet mapped. Decimal values are exact
 * strings as the vendor gave them (32nds already converted). */
export interface Quote {
  idType: IdType;
  id: string;
  bid?: string;
  ask?: string;
  /** The vendor's single price, only when it sent one (a mid, a close or a last). */
  price?: { value: string; field: "mid" | "close" | "last"; given?: string };
  /** The quote time as an instant, ISO 8601 UTC ("…Z"). */
  timeUtc: string;
  /** The time as the vendor wrote it, and the zone it was read in. */
  sourceTime: { local: string; zone: string };
  unused: UnusedField[];
}

export type ParsedRow =
  | { line: number; raw: string; ok: true; quote: Quote }
  | { line: number; raw: string; ok: false; error: string };

export interface ParsedFile {
  format: string;
  /** The file's own as-of (UTC ISO), when it states one. */
  asOf: string | null;
  /** True when the file says it is synthetic. */
  synthetic: boolean;
  rows: ParsedRow[];
  /** Problems with the file as a whole (a bad header, a count mismatch). */
  problems: string[];
}

/** A file that cannot be read at all: answered as HTTP 422. */
export class FileFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileFormatError";
  }
}
