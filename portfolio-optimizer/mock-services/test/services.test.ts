// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's read over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows. Adapted from correlation-matrix (from var-calculator,
// fx-forwards and sigma-moves); adds the SOFR series.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { status } from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  IdentifierTypeProto,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  UUID,
  decimalString,
  timestampMillis,
  type PriceProtoT,
} from "../../shared/ledger";
import { DATA_DIR, loadStore, readLines } from "../src/store";
import { DEFAULT_LIMIT, MockError, priceSearch, securitySearch } from "../src/services";
import { startServer } from "../src/server";
import * as closes from "../../web/src/lib/server/closes";
import { SOFR_ID, TICKERS } from "../../web/src/lib/server/optimizer";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const SPY = index.tickers.SPY;
const BTC = index.tickers.BTCUSD;
const SOFR = index.series.SOFR;
const filterFor = (s: { securityUuid: string }) => closes.securityIdFilter(s.securityUuid);
const day = (p: PriceProtoT) => new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10);
const uuidOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString();

function code(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof MockError ? e.code : -1;
  }
  return undefined;
}

describe("data/", () => {
  test("the six tickers and the SOFR series are recorded: ETFs (23), BTCUSD (50), stocks (20), SOFR (35)", () => {
    expect(Object.keys(index.tickers)).toEqual([...TICKERS]);
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines.map((l) => [l.ticker ?? l.identifier, l.productType])).toEqual([
      ["SPY", 23],
      ["XLK", 23],
      ["TQQQ", 23],
      ["BTCUSD", 50],
      ["AAPL", 20],
      ["NVDA", 20],
      ["SOFR", 35],
    ]);
    expect(store.securities.map((s) => uuidOf(s.getUuid()))).toEqual(lines.map((l) => l.uuid));
  });

  test("each line's readable fields agree with its proto", () => {
    for (const t of [...TICKERS, SOFR_ID]) {
      const meta = index.tickers[t] ?? index.series[t];
      const lines = readLines(join(DATA_DIR, meta.file));
      expect(lines).toHaveLength(meta.rows);
      const byAsOf = new Map(
        store.prices
          .filter((p) => uuidOf(p.getSecurity()?.getUuid()) === meta.securityUuid)
          .map((p) => [timestampMillis(p.getAsOf()), p] as const)
      );
      expect(byAsOf.size).toBe(meta.rows);
      for (const l of lines) {
        const p = byAsOf.get(Date.parse(l.asOf));
        expect(p, `${t} ${l.asOf}`).toBeDefined();
        expect(decimalString(p!.getPrice())).toBe(l.price);
      }
    }
  });

  test("about three years: 1 Dec 2023 to 4 Dec 2026 (BTCUSD to 5 Dec, weekends too; AAPL and NVDA from 13 Oct 2025)", () => {
    for (const t of ["SPY", "XLK", "TQQQ"]) {
      expect(index.tickers[t]).toMatchObject({ rows: 755, first: { asOf: "2023-12-01T00:00:00Z" }, last: { asOf: "2026-12-04T00:00:00Z" } });
    }
    expect(BTC).toMatchObject({ rows: 1101, last: { asOf: "2026-12-05T00:00:00Z" } });
    for (const t of ["AAPL", "NVDA"]) {
      expect(index.tickers[t]).toMatchObject({ rows: 289, first: { asOf: "2025-10-13T00:00:00Z" }, last: { asOf: "2026-12-04T00:00:00Z" } });
    }
  });

  test("SOFR: the 21 fixings from 4 Nov to 4 Dec 2026", () => {
    expect(SOFR).toMatchObject({ rows: 21, first: { asOf: "2026-11-04T05:00:00Z" }, last: { asOf: "2026-12-04T05:00:00Z", price: "3.91" } });
  });
});

describe("Security.Search", () => {
  test("finds each ticker by EXCH_TICKER", () => {
    for (const t of TICKERS) {
      const [r] = securitySearch(store, closes.securitySearchRequest(t));
      expect(r.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([index.tickers[t].securityUuid]);
    }
  });

  test("finds the SOFR series by SERIES_ID", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest(SOFR_ID, IdentifierTypeProto.SERIES_ID));
    expect(r.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([SOFR.securityUuid]);
  });

  test("the identifier type must match too", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest("SPY", IdentifierTypeProto.CUSIP));
    expect(r.getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT, as on ledger-service", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
  });

  test("a timestamp without a time zone is INVALID_ARGUMENT", () => {
    const req = closes.securitySearchRequest("SPY");
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("no limit: the default 1,000 with its warning; BTCUSD's 1,101 truncate, newest first", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(filterFor(BTC));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(DEFAULT_LIMIT);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
    expect([r.getTruncated(), r.getRowCap()]).toEqual([true, DEFAULT_LIMIT]);
    expect(day(r.getPriceResponseList()[0])).toBe("2026-12-05");
  });

  test("an explicit limit above the rows: everything, no warning", () => {
    const req = closes.priceSearchRequest(filterFor(SPY), 10_000, Math.ceil(Date.now() / 1000));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(755);
    expect(r.getErrorsOrWarnings()).toBeUndefined();
    expect(r.getTruncated()).toBe(false);
  });

  test("date_range is inclusive at both ends", () => {
    const req = closes.priceSearchRequest(filterFor(SPY), 100, Date.UTC(2026, 11, 4) / 1000, Date.UTC(2026, 10, 30) / 1000);
    const days = priceSearch(store, req)[0].getPriceResponseList().map(day);
    expect(days).toEqual(["2026-12-04", "2026-12-03", "2026-12-02", "2026-12-01", "2026-11-30"]);
  });

  test("an unsupported filter is rejected, never ignored", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(
      closes.securitySearchRequest("SPY").getSearchSecurityInput()!
    );
    expect(code(() => priceSearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("the page's read over gRPC (loopback)", () => {
  let stop: () => void;
  let searches: closes.Searches;

  beforeAll(async () => {
    const { server, port } = await startServer("127.0.0.1:0", store);
    stop = () => server.forceShutdown();
    const addr = `127.0.0.1:${port}`;
    searches = { security: closes.createSecuritySearch(addr), price: closes.createPriceSearch(addr) };
  });
  afterAll(() => stop?.());

  test("fetchClosesByIdentifier reads SPY's 755 closes, oldest first", async () => {
    const rows = await closes.fetchClosesByIdentifier("SPY", IdentifierTypeProto.EXCH_TICKER, searches);
    expect(rows).toHaveLength(755);
    expect(rows[0].date).toBe("2023-12-01");
    expect(rows[rows.length - 1]).toEqual({ date: "2026-12-04", close: Number(SPY.last.price) });
  });

  test("an unknown ticker gives no closes", async () => {
    expect(await closes.fetchClosesByIdentifier("QQQ", IdentifierTypeProto.EXCH_TICKER, searches)).toEqual([]);
  });

  test("an error from the server reaches the client as a gRPC status", async () => {
    await expect(searches.security(new QuerySecurityRequestProto())).rejects.toMatchObject({
      code: status.INVALID_ARGUMENT,
    });
  });
});
