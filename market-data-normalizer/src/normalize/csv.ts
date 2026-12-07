/**
 * Vendor A (SYNTHETIC format): an end-of-day CSV of bid/ask quotes.
 *
 *   # any comment line          (# as_of=<ISO UTC> sets the file's as-of)
 *   id_type,id,bid,ask,bid_size,ask_size,quote_date,quote_time,time_zone
 *   CUSIP,91282CJN2,99.203125,99.21875,5000000,5000000,2026-12-04,16:59:30,America/New_York
 *
 * Columns are found by header name, in any order. id_type is CUSIP, ISIN
 * or TICKER. bid and ask are decimals; either may be empty (a one-sided
 * quote) but not both. Sizes have no PriceProto field and are listed as
 * unused. The time is local in the row's time_zone (IANA).
 *
 * Extend here: quoted fields (RFC 4180), other delimiters, a header alias
 * table per vendor.
 */
import { localToUtc } from "./time.js";
import { FileFormatError, type ParsedFile, type ParsedRow, type UnusedField } from "./types.js";
import { RowError, positiveDecimal } from "./values.js";
import type { IdType } from "./identifiers.js";

export const CSV_COLUMNS = ["id_type", "id", "bid", "ask", "bid_size", "ask_size", "quote_date", "quote_time", "time_zone"];
const ID_TYPES: IdType[] = ["CUSIP", "ISIN", "TICKER"];

export function parseCsv(text: string): ParsedFile {
  const lines = text.split(/\r?\n/);
  let asOf: string | null = null;
  let synthetic = false;
  let header: string[] | null = null;
  const rows: ParsedRow[] = [];
  lines.forEach((rawLine, i) => {
    const line = i + 1;
    const raw = rawLine.trim();
    if (raw === "") return;
    if (raw.startsWith("#")) {
      if (/synthetic/i.test(raw)) synthetic = true;
      const m = /^#\s*as_of\s*=\s*(\S+)/.exec(raw);
      if (m) {
        if (Number.isNaN(Date.parse(m[1])) || !/Z$|[+-]\d{2}:\d{2}$/.test(m[1])) {
          throw new FileFormatError(`line ${line}: as_of "${m[1]}" must be an ISO date-time with Z or an offset`);
        }
        asOf = new Date(m[1]).toISOString().replace(".000Z", "Z");
      }
      return;
    }
    if (raw.includes('"')) {
      rows.push({ line, raw, ok: false, error: "quoted CSV fields are not supported" });
      return;
    }
    const cells = raw.split(",").map((c) => c.trim());
    if (!header) {
      header = cells.map((c) => c.toLowerCase());
      const missing = CSV_COLUMNS.filter((c) => !header!.includes(c));
      if (missing.length) throw new FileFormatError(`line ${line}: header lacks ${missing.join(", ")}`);
      return;
    }
    const h = header;
    try {
      if (cells.length !== h.length) throw new RowError(`${cells.length} fields, the header has ${h.length}`);
      const get = (c: string) => cells[h.indexOf(c)];
      const idType = get("id_type").toUpperCase() as IdType;
      if (!ID_TYPES.includes(idType)) throw new RowError(`id_type "${get("id_type")}" is not CUSIP, ISIN or TICKER`);
      const bid = positiveDecimal("bid", get("bid"));
      const ask = positiveDecimal("ask", get("ask"));
      if (bid === undefined && ask === undefined) throw new RowError("neither bid nor ask");
      const zone = get("time_zone");
      const unused: UnusedField[] = [];
      for (const c of ["bid_size", "ask_size"]) {
        if (get(c) !== "") unused.push({ field: c, value: get(c), reason: "PriceProto has no quote size field (trade_size is for trades)" });
      }
      for (const c of h.filter((c) => !CSV_COLUMNS.includes(c))) {
        unused.push({ field: c, value: get(c), reason: "column not part of the Vendor A format" });
      }
      rows.push({
        line,
        raw,
        ok: true,
        quote: {
          idType,
          id: get("id"),
          ...(bid !== undefined ? { bid } : {}),
          ...(ask !== undefined ? { ask } : {}),
          timeUtc: localToUtc(get("quote_date"), get("quote_time"), zone),
          sourceTime: { local: `${get("quote_date")} ${get("quote_time")}`, zone },
          unused,
        },
      });
    } catch (e) {
      rows.push({ line, raw, ok: false, error: (e as Error).message });
    }
  });
  if (!header) throw new FileFormatError("no header line");
  return { format: "vendor-a-csv", asOf, synthetic, rows, problems: [] };
}
