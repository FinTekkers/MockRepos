// The three parsers and the normaliser on the synthetic samples
// (data/samples/), plus small inline files for the edge cases. Expected
// UTC times and 32nds were checked with Python (zoneinfo, fractions).
import { describe, expect, test } from "vitest";
import { parseCsv } from "../src/normalize/csv.js";
import { parseFixed } from "../src/normalize/fixed.js";
import { parseJson } from "../src/normalize/json.js";
import { FORMATS } from "../src/normalize/formats.js";
import { normalize, staleFlags, type NormalizeResult, type ResultRow } from "../src/normalize/price.js";
import { FileFormatError } from "../src/normalize/types.js";
import { PriceProto, decodeDecimal, toCanonicalString } from "../shared/ledger.js";
import { lookup, sample } from "./helpers.js";

const run = (id: string, text: string, opts = {}) => normalize(FORMATS.find((f) => f.id === id)!.parse(text), lookup, opts);
const status = (r: NormalizeResult) => r.rows.map((x) => `${x.line} ${x.status}`);
type Normalized = Extract<ResultRow, { status: "normalized" }>;
const norm = (r: NormalizeResult, line: number) => r.rows.find((x) => x.line === line) as Normalized;

describe("Vendor A CSV (bid/ask)", () => {
  const r = run("vendor-a-csv", sample("vendor-a-quotes.csv"));

  test("every row is reported: 6 normalized, 2 unmapped, 2 rejected, 1 stale", () => {
    expect(r.summary).toEqual({ rows: 10, normalized: 6, unmapped: 2, rejected: 2, stale: 1 });
    expect([r.synthetic, r.asOf, r.asOfFrom]).toEqual([true, "2026-12-04T22:00:00Z", "file"]);
  });

  test("bid and ask exactly as sent, price left unset (no invented mid), UTC as-of", () => {
    const x = norm(r, 4);
    expect(x.price).toMatchObject({
      price: null,
      bid: "99.203125",
      ask: "99.21875",
      asOf: { timestamp: "2026-12-04T21:59:30Z", timeZone: "UTC" },
      priceType: "PERCENTAGE",
      priceSource: "QUOTE",
      priceKind: "CLOSE",
      security: { uuid: "3dfa1140-cbbd-451f-b7f9-796f10d0abff" },
    });
    expect(x.notSet.map((n) => n.field)).toContain("price");
    expect(x.unused.map((u) => u.field)).toEqual(["bid_size", "ask_size"]);
    expect(x.sourceTime).toEqual({ local: "2026-12-04 16:59:30", zone: "America/New_York" });
  });

  test("an ISIN maps to the same security as its CUSIP; a one-sided quote keeps only its side", () => {
    expect(norm(r, 5).price.security.identifiers).toEqual([
      { type: "CUSIP", value: "91282CPJ4" },
      { type: "ISIN", value: "US91282CPJ44" },
    ]);
    const aapl = norm(r, 7);
    expect([aapl.price.bid, aapl.price.ask, aapl.security.fintekkersUuid]).toEqual(["240.10", null, null]);
    expect(aapl.notSet.map((n) => n.field)).toEqual(expect.arrayContaining(["ask", "security.uuid"]));
  });

  test("unmapped and rejected rows carry their reason, never silently dropped", () => {
    expect(r.rows.filter((x) => x.status !== "normalized")).toMatchObject([
      { line: 9, status: "unmapped", reason: "TICKER QQQ is not in data/identifiers.json", values: { bid: "640.10", ask: "640.15" } },
      { line: 10, status: "unmapped", reason: 'CUSIP "91282CJN3" has check digit 3, expected 2' },
      { line: 12, status: "rejected", error: expect.stringMatching(/^bid 0 is not a price/) },
      { line: 13, status: "rejected", error: "2026-12-04 25:00:00 is not a valid date and time" },
    ]);
  });

  test("stale: EUR/USD quoted 48 h before the as-of; a request asOf overrides the file's", () => {
    expect(norm(r, 11).flags).toEqual([{ code: "stale", message: "quoted 48.0 hours before the as-of 2026-12-04T22:00:00Z (max 24)" }]);
    const later = run("vendor-a-csv", sample("vendor-a-quotes.csv"), { asOf: "2026-12-06T22:00:00Z" });
    expect([later.asOfFrom, later.summary.stale]).toEqual(["request", 6]);
    expect(run("vendor-a-csv", sample("vendor-a-quotes.csv"), { maxAgeHours: 72 }).summary.stale).toBe(0);
  });

  test("a file without the required header is unreadable (422), quoted fields are rejected per row", () => {
    expect(() => parseCsv("id,bid\nSPY,1")).toThrow(FileFormatError);
    const p = parseCsv(`id_type,id,bid,ask,bid_size,ask_size,quote_date,quote_time,time_zone\nTICKER,"SPY",1,2,,,2026-12-04,16:00,UTC`);
    expect(p.rows[0]).toMatchObject({ ok: false, error: "quoted CSV fields are not supported" });
  });
});

describe("Vendor B JSON (last/close)", () => {
  const r = run("vendor-b-json", sample("vendor-b-closes.json"));

  test("5 normalized, 1 unmapped, 3 rejected", () => {
    expect(status(r)).toEqual(["1 normalized", "2 normalized", "3 normalized", "4 normalized", "5 normalized", "6 unmapped", "7 rejected", "8 rejected", "9 rejected"]);
    expect(r.summary.stale).toBe(1);
  });

  test("close is the price (CLOSE, MARKET); a sent last is listed as unused, not dropped", () => {
    const spy = norm(r, 1);
    expect(spy.price).toMatchObject({ price: "728.08", bid: null, ask: null, priceKind: "CLOSE", priceSource: "MARKET" });
    expect(spy.unused).toMatchObject([{ field: "last", value: "728.10" }]);
  });

  test("last alone is an intraday trade price; a timestamp with no offset is read in the file's zone", () => {
    const aapl = norm(r, 2);
    expect(aapl.price).toMatchObject({ price: "240.12", priceKind: "INTRADAY", priceSource: "TRADE" });
    expect(aapl.price.asOf.timestamp).toBe("2026-12-04T20:45:00Z");
  });

  test("a JSON number is noted as converted; a quote after the as-of is flagged; an extra field is unused", () => {
    const fx = norm(r, 3);
    expect(fx.converted).toEqual([{ field: "close", sent: "JSON number 1.1655", stored: "1.1655" }]);
    expect(fx.flags[0].code).toBe("afterAsOf");
    expect(norm(r, 5).unused).toMatchObject([{ field: "venue", value: '"OTC"' }]);
  });

  test("the reasons for the rejected quotes, including a time that does not exist (DST)", () => {
    expect(r.rows.slice(6).map((x) => (x.status === "rejected" ? x.error : x.status))).toEqual([
      "neither close nor last",
      "needs exactly one of cusip, isin, ticker (got isin, ticker)",
      "2026-03-08 02:30:00 does not exist in America/New_York (clocks went forward)",
    ]);
    expect(() => parseJson("[1,2]")).toThrow(/quotes/);
    expect(() => parseJson("{")).toThrow(FileFormatError);
  });
});

describe("Vendor C fixed-width (Treasury mids in 32nds)", () => {
  const r = run("vendor-c-fixed", sample("vendor-c-treasuries.txt"));

  test("the header's London 17:00 is the as-of (17:00Z in December); 5 normalized, 1 unmapped, 1 rejected", () => {
    expect([r.asOf, r.synthetic, r.problems]).toEqual(["2026-12-04T17:00:00Z", true, []]);
    expect(r.summary).toEqual({ rows: 7, normalized: 5, unmapped: 1, rejected: 1, stale: 1 });
  });

  test("mids converted exactly from 32nds into price; no bid or ask is made up", () => {
    expect(r.rows.slice(0, 5).map((x) => (x as Normalized).price.price)).toEqual(["99.453125", "99.21875", "93.5078125", "89.515625", "89.375"]);
    const x = norm(r, 4);
    expect(x.converted).toEqual([{ field: "mid", sent: "93-162 (32nds)", stored: "93.5078125" }]);
    expect(x.price).toMatchObject({ bid: null, ask: null, priceSource: "QUOTE", priceType: "PERCENTAGE", asOf: { timestamp: "2026-12-04T16:30:00Z" } });
  });

  test("a trailer count that disagrees, or none, is a file problem; a missing header is unreadable", () => {
    const text = sample("vendor-c-treasuries.txt");
    expect(parseFixed(text.replace("T000007", "T000009")).problems).toEqual(["the T record says 9 D records, the file has 7"]);
    expect(parseFixed(text.replace(/T000007\n?/, "")).problems[0]).toMatch(/no T/);
    expect(() => parseFixed(text.split("\n").slice(1).join("\n"))).toThrow(/H \(header\)/);
  });
});

describe("the PriceProto bytes", () => {
  test("decode to the same values as the summary (exact decimals, uuid, UTC timestamp)", () => {
    const x = norm(run("vendor-c-fixed", sample("vendor-c-treasuries.txt")), 2);
    const p = PriceProto.deserializeBinary(new Uint8Array(Buffer.from(x.proto, "base64")));
    expect(toCanonicalString(decodeDecimal(p.getPrice()!))).toBe("99.453125");
    expect(p.hasBid()).toBe(false);
    expect(Buffer.from(p.getSecurity()!.getUuid()!.getRawUuid_asU8()).toString("hex")).toBe("01970ad34176 4ce9a5f4b13758879d5f".replace(" ", ""));
    expect(p.getAsOf()!.getTimestamp()!.getSeconds()).toBe(Date.UTC(2026, 11, 4, 16, 30) / 1000);
    expect(p.getAsOf()!.getTimeZone()).toBe("UTC");
  });

  test("stale flags: at exactly the max age the quote is fresh; no as-of means no check, said so", () => {
    expect(staleFlags("2026-12-03T22:00:00Z", "2026-12-04T22:00:00Z", 24)).toEqual([]);
    const r = run("vendor-b-json", JSON.stringify({ quotes: [{ ticker: "SPY", close: "1", timestamp: "2026-12-04T16:00:00Z" }] }));
    expect([r.asOfFrom, r.problems]).toEqual(["none", ["no as-of (in the file or the request): stale check skipped"]]);
  });
});
