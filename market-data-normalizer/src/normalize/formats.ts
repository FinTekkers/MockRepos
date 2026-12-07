/**
 * The three input formats (all SYNTHETIC vendor formats, invented for this
 * starter), as GET /formats describes them and POST /normalize?format=
 * selects them.
 *
 * Extend here: register a new vendor by adding a parser that returns a
 * ParsedFile; the normaliser and the API need no change.
 */
import { CSV_COLUMNS, parseCsv } from "./csv.js";
import { parseFixed } from "./fixed.js";
import { parseJson } from "./json.js";
import type { ParsedFile } from "./types.js";

export interface FormatInfo {
  id: string;
  name: string;
  contentType: string;
  description: string;
  /** What each vendor value becomes on the PriceProto. */
  mapping: Record<string, string>;
  sample: string;
}

export interface Format extends FormatInfo {
  parse(text: string): ParsedFile;
}

export const FORMATS: Format[] = [
  {
    id: "vendor-a-csv",
    name: "Vendor A: end-of-day bid/ask CSV (synthetic format)",
    contentType: "text/csv",
    description: `Comma-separated with a header row (${CSV_COLUMNS.join(", ")}); '#' comment lines, '# as_of=<ISO UTC>' sets the file's as-of. Times are local in each row's IANA time_zone.`,
    mapping: {
      bid: "bid",
      ask: "ask",
      "(no mid)": "price left unset: never computed from bid/ask",
      "bid_size, ask_size": "unused (no PriceProto field)",
      "quote_date + quote_time in time_zone": "as_of (UTC)",
      "id_type + id": "security.identifiers via data/identifiers.json",
    },
    sample: "vendor-a-quotes.csv",
    parse: parseCsv,
  },
  {
    id: "vendor-b-json",
    name: "Vendor B: last/close JSON (synthetic format)",
    contentType: "application/json",
    description:
      'An object with "asOf", "timeZone" and a "quotes" array; each quote has one of cusip/isin/ticker, "close" and/or "last", and an ISO "timestamp" (no offset: read in timeZone).',
    mapping: {
      close: "price (price_kind CLOSE, price_source MARKET)",
      last: "price (price_kind INTRADAY, price_source TRADE) only when there is no close; else unused",
      timestamp: "as_of (UTC)",
      "cusip / isin / ticker": "security.identifiers via data/identifiers.json",
    },
    sample: "vendor-b-closes.json",
    parse: parseJson,
  },
  {
    id: "vendor-c-fixed",
    name: "Vendor C: fixed-width Treasury mids in 32nds (synthetic format)",
    contentType: "text/plain",
    description:
      "H record (date 2–9, time 10–15, IANA zone 16–47), D records (CUSIP 2–10, mid in 32nds 11–20 such as 99-16+, date 21–28, time 29–34), T record (count 2–7). Times are local in the header's zone.",
    mapping: {
      "mid (32nds)": "price, converted exactly (99-16+ = 99.515625; price_source QUOTE, price_type PERCENTAGE)",
      "(no bid/ask)": "bid and ask left unset",
      "date + time in the header zone": "as_of (UTC)",
      CUSIP: "security.identifiers via data/identifiers.json",
    },
    sample: "vendor-c-treasuries.txt",
    parse: parseFixed,
  },
];

export const formatById = (id: string) => FORMATS.find((f) => f.id === id);
