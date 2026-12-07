// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's read over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows. Adapted from var-calculator (from sigma-moves).
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { status } from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  IdentifierTypeProto,
  PriceProto,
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
import { SERIES } from "../../web/src/lib/server/validation";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const meta = (id: string) => index.series[id];
const filterFor = (id: string) => closes.securityIdFilter(meta(id).securityUuid);
const day = (p: PriceProtoT) => new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10);
const uuidOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString();
const fromB64 = (b64: string) => PriceProto.deserializeBinary(new Uint8Array(Buffer.from(b64, "base64")));
const dec = (has: boolean, d: Parameters<typeof decimalString>[0]) => (has ? decimalString(d) ?? null : null);

function code(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof MockError ? e.code : -1;
  }
  return undefined;
}

describe("data/", () => {
  test("one security per series: three Treasury types by CUSIP, ETF, crypto and FX by ticker", () => {
    expect(Object.keys(index.series)).toEqual(SERIES.map((s) => s.id));
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines.map((l) => [l.id, l.productType])).toEqual([
      ["912797TM9", 1],
      ["91282CJN2", 2],
      ["91282CPJ4", 2],
      ["912810UP1", 3],
      ["SPY", 23],
      ["BTCUSD", 50],
      ["EUR/USD", 41],
    ]);
    expect(store.securities.map((s) => uuidOf(s.getUuid()))).toEqual(lines.map((l) => l.uuid));
  });

  test("each line's readable price, bid and ask agree with its proto", () => {
    const byKey = new Map(store.prices.map((p) => [`${uuidOf(p.getUuid())}`, p] as const));
    let n = 0;
    for (const s of SERIES) {
      const lines = readLines(join(DATA_DIR, meta(s.id).file));
      expect(lines).toHaveLength(meta(s.id).rows);
      for (const l of lines) {
        const p = fromB64(l.proto);
        const stored = byKey.get(`${uuidOf(p.getUuid())}`)!;
        expect(day(stored) + "T00:00:00Z").toBe(l.asOf);
        expect([dec(stored.hasPrice(), stored.getPrice()), dec(stored.hasBid(), stored.getBid()), dec(stored.hasAsk(), stored.getAsk())]).toEqual([
          l.price,
          l.bid,
          l.ask,
        ]);
        expect(uuidOf(stored.getSecurity()?.getUuid())).toBe(meta(s.id).securityUuid);
        n++;
      }
    }
    expect(n).toBe(store.prices.length);
  });

  test("the window: 1 Jun to 4 Dec 2026 (BTCUSD 5 Dec; EUR/USD stops 9 Oct, as the live FX loader did)", () => {
    for (const id of ["912797TM9", "91282CJN2", "91282CPJ4", "912810UP1", "SPY"]) {
      expect([meta(id).first.asOf, meta(id).last.asOf]).toEqual(["2026-06-01T00:00:00Z", "2026-12-04T00:00:00Z"]);
    }
    expect(meta("BTCUSD").last.asOf).toBe("2026-12-05T00:00:00Z");
    expect(meta("EUR/USD").last.asOf).toBe("2026-10-09T00:00:00Z");
  });

  test("FedInvest: bid/ask on the 6 days from 27 Nov, no price on 4 Dec; nothing else has quotes", () => {
    for (const id of ["912797TM9", "91282CJN2", "91282CPJ4", "912810UP1"]) {
      expect([meta(id).withBidAsk, meta(id).withoutPrice, meta(id).last.price]).toEqual([6, 1, null]);
    }
    for (const id of ["SPY", "BTCUSD", "EUR/USD"]) expect([meta(id).withBidAsk, meta(id).withoutPrice]).toEqual([0, 0]);
  });
});

describe("Security.Search", () => {
  test("finds each series by its identifier: CUSIP or EXCH_TICKER", () => {
    for (const s of SERIES) {
      const [r] = securitySearch(store, closes.securitySearchRequest(s.identifier, s.identifierType));
      expect(r.getSecurityResponseList().map((x) => uuidOf(x.getUuid()))).toEqual([meta(s.id).securityUuid]);
    }
  });

  test("the identifier type must match too", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest("91282CJN2", IdentifierTypeProto.EXCH_TICKER));
    expect(r.getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT; a timestamp without a zone too", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
    const req = closes.securitySearchRequest("SPY");
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("no limit: the default 1,000 rows with its warning, newest first", () => {
    const [r] = priceSearch(store, new QueryPriceRequestProto().setSearchPriceInput(filterFor("BTCUSD")));
    expect(r.getPriceResponseList()).toHaveLength(188);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
    expect(r.getTruncated()).toBe(false);
    expect(day(r.getPriceResponseList()[0])).toBe("2026-12-05");
  });

  test("a small limit truncates and says so", () => {
    const req = closes.priceSearchRequest(filterFor("SPY"), 10, Math.ceil(Date.now() / 1000));
    const [r] = priceSearch(store, req);
    expect([r.getPriceResponseList().length, r.getTruncated(), r.getRowCap()]).toEqual([10, true, 10]);
  });

  test("date_range is inclusive at both ends; the bill's duplicate rows both come back", () => {
    const req = closes.priceSearchRequest(filterFor("912797TM9"), 100, Date.UTC(2026, 5, 10) / 1000, Date.UTC(2026, 5, 9) / 1000);
    expect(priceSearch(store, req)[0].getPriceResponseList().map(day)).toEqual(["2026-06-10", "2026-06-10", "2026-06-09"]);
  });

  test("an unsupported filter is rejected, never ignored", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(closes.securitySearchRequest("SPY").getSearchSecurityInput()!);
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

  test("fetchObservationsByIdentifier reads a Treasury by CUSIP, oldest first, null where unset", async () => {
    const rows = await closes.fetchObservationsByIdentifier("912810UP1", IdentifierTypeProto.CUSIP, searches);
    expect(rows).toHaveLength(129);
    expect(rows[0]).toEqual({ date: "2026-06-01", price: Number(meta("912810UP1").first.price), bid: null, ask: null });
    expect(rows[rows.length - 1]).toMatchObject({ date: "2026-12-04", price: null });
  });

  test("an unknown identifier gives no rows; a server error arrives as a gRPC status", async () => {
    expect(await closes.fetchObservationsByIdentifier("QQQ", IdentifierTypeProto.EXCH_TICKER, searches)).toEqual([]);
    await expect(searches.security(new QuerySecurityRequestProto())).rejects.toMatchObject({ code: status.INVALID_ARGUMENT });
  });
});
