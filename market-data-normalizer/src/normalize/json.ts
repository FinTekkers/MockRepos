/**
 * Vendor B (SYNTHETIC format): a JSON file of last-trade and closing prices.
 *
 *   { "asOf": "2026-12-04T21:30:00Z", "timeZone": "America/New_York",
 *     "synthetic": true,
 *     "quotes": [ { "ticker": "SPY", "last": "728.10", "close": "728.08",
 *                   "timestamp": "2026-12-04T16:00:00-05:00" }, … ] }
 *
 * Each quote names its security by exactly one of "cusip", "isin" or
 * "ticker". "close" (the official close) becomes the price when present;
 * otherwise "last" (the latest trade) does, as an intraday price. When both
 * are sent, last is listed as unused: one PriceProto per row, and neither
 * value stands in for the other. Values may be strings (exact) or JSON
 * numbers (read as their shortest decimal form). A timestamp with no offset
 * is read in the file's timeZone.
 *
 * Extend here: one PriceProto per value (close and last both stored, with
 * price_kind CLOSE and INTRADAY), a volume field, nested vendor payloads.
 */
import { isoToUtc } from "./time.js";
import { FileFormatError, type ParsedFile, type ParsedRow, type UnusedField } from "./types.js";
import { RowError, positiveDecimal } from "./values.js";
import type { IdType } from "./identifiers.js";

const ID_KEYS: Record<string, IdType> = { cusip: "CUSIP", isin: "ISIN", ticker: "TICKER" };
const KNOWN = new Set([...Object.keys(ID_KEYS), "last", "close", "timestamp"]);

export function parseJson(text: string): ParsedFile {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new FileFormatError("not valid JSON");
  }
  const o = (doc ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.quotes)) throw new FileFormatError('expected an object with a "quotes" array');
  const zone = typeof o.timeZone === "string" ? o.timeZone : null;
  let asOf: string | null = null;
  if (o.asOf !== undefined) {
    if (typeof o.asOf !== "string" || !/(Z|[+-]\d{2}:\d{2})$/.test(o.asOf) || Number.isNaN(Date.parse(o.asOf))) {
      throw new FileFormatError('"asOf" must be an ISO date-time with Z or an offset');
    }
    asOf = new Date(o.asOf).toISOString().replace(".000Z", "Z");
  }

  const rows: ParsedRow[] = (o.quotes as unknown[]).map((q, i): ParsedRow => {
    const line = i + 1;
    const raw = JSON.stringify(q);
    try {
      if (!q || typeof q !== "object" || Array.isArray(q)) throw new RowError("a quote must be an object");
      const r = q as Record<string, unknown>;
      const ids = Object.keys(ID_KEYS).filter((k) => r[k] !== undefined && r[k] !== null);
      if (ids.length !== 1) throw new RowError(`needs exactly one of cusip, isin, ticker (got ${ids.length ? ids.join(", ") : "none"})`);
      if (typeof r[ids[0]] !== "string") throw new RowError(`${ids[0]} must be a string`);
      const num = (k: string) => {
        const v = r[k];
        if (v !== undefined && v !== null && typeof v !== "string" && typeof v !== "number") throw new RowError(`${k} must be a string or number`);
        return positiveDecimal(k, v as string | number | null | undefined);
      };
      const close = num("close");
      const last = num("last");
      if (close === undefined && last === undefined) throw new RowError("neither close nor last");
      if (typeof r.timestamp !== "string") throw new RowError("timestamp missing");
      const { utc, zone: readIn } = isoToUtc(r.timestamp, zone);
      const unused: UnusedField[] = [];
      if (close !== undefined && last !== undefined) {
        unused.push({ field: "last", value: last, reason: "the close is the price; one PriceProto per row (see Extend here)" });
      }
      for (const k of Object.keys(r).filter((k) => !KNOWN.has(k))) {
        unused.push({ field: k, value: JSON.stringify(r[k]), reason: "field not part of the Vendor B format" });
      }
      const given = (k: string) => (typeof r[k] === "number" ? { given: `JSON number ${String(r[k])}` } : {});
      return {
        line,
        raw,
        ok: true,
        quote: {
          idType: ID_KEYS[ids[0]],
          id: r[ids[0]] as string,
          price: close !== undefined ? { value: close, field: "close", ...given("close") } : { value: last!, field: "last", ...given("last") },
          timeUtc: utc,
          sourceTime: { local: r.timestamp, zone: readIn },
          unused,
        },
      };
    } catch (e) {
      return { line, raw, ok: false, error: (e as Error).message };
    }
  });
  return { format: "vendor-b-json", asOf, synthetic: o.synthetic === true, rows, problems: [] };
}
