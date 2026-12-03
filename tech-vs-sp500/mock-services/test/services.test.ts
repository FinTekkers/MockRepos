// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's read over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { status } from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  UUID,
  decimalString,
  timestampMillis,
  type PriceProtoT,
} from "../../shared/ledger";
import { DATA_DIR, loadStore, readLines } from "../src/store";
import {
  DEFAULT_LIMIT,
  MockError,
  priceSearch,
  securitySearch,
} from "../src/services";
import { startServer } from "../src/server";
import * as closes from "../../web/src/lib/server/closes";
import { loadFreeTechVsSp500 } from "../../web/src/lib/server/free-tech-vs-sp500";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const SPY = index.tickers.SPY;
const XLK = index.tickers.XLK;
const spyFilter = () => closes.securityIdFilter(SPY.securityUuid);
const day = (p: PriceProtoT) =>
  new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10);

function code(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof MockError ? e.code : -1;
  }
  return undefined;
}

describe("data/", () => {
  test("each line's readable fields agree with its proto", () => {
    for (const ticker of Object.keys(index.tickers)) {
      const lines = readLines(join(DATA_DIR, "prices", `${ticker}.jsonl`));
      expect(lines).toHaveLength(index.tickers[ticker].rows);
      const protos = store.prices.filter(
        (p) =>
          UUID.fromUUIDProto(p.getSecurity()?.getUuid())?.toString() ===
          index.tickers[ticker].securityUuid
      );
      const byAsOf = new Map(
        protos.map((p) => [timestampMillis(p.getAsOf()), p] as const)
      );
      for (const l of lines) {
        const p = byAsOf.get(Date.parse(l.asOf));
        expect(p, l.asOf).toBeDefined();
        expect(decimalString(p!.getPrice())).toBe(l.price);
      }
    }
  });
});

describe("Security.Search", () => {
  test("finds a fund by EXCH_TICKER (the page's request)", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest("SPY"));
    const found = r.getSecurityResponseList();
    expect(found).toHaveLength(1);
    expect(UUID.fromUUIDProto(found[0].getUuid())?.toString()).toBe(
      SPY.securityUuid
    );
  });

  test("an unknown ticker finds nothing", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest("NOPE"));
    expect(r.getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT, as on ledger-service", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(
      status.INVALID_ARGUMENT
    );
  });

  test("a timestamp without a time zone is INVALID_ARGUMENT", () => {
    const req = closes.securitySearchRequest("SPY");
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("no limit: the newest 1,000 with the default-limit warning", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(spyFilter());
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(DEFAULT_LIMIT);
    expect(
      r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()
    ).toBe("Results limited to 1000 records");
    expect(r.getTruncated()).toBe(true);
    expect(day(r.getPriceResponseList()[0])).toBe(SPY.last.asOf.slice(0, 10));
  });

  test("limit above 10,000 is clamped silently; the whole history fits", () => {
    const req = closes.priceSearchRequest(
      spyFilter(),
      1_000_000,
      Math.ceil(Date.now() / 1000)
    );
    const [r] = priceSearch(store, req);
    expect(r.getErrorsOrWarnings()).toBeUndefined();
    expect(r.getTruncated()).toBe(false);
    expect(r.getPriceResponseList()).toHaveLength(SPY.rows);
  });

  test("date_range is inclusive at both ends; newest first", () => {
    const req = closes.priceSearchRequest(
      spyFilter(),
      100,
      Date.UTC(2026, 10, 27) / 1000,
      Date.UTC(2026, 10, 24) / 1000
    );
    const days = priceSearch(store, req)[0].getPriceResponseList().map(day);
    expect(days[0]).toBe("2026-11-27");
    expect(days[days.length - 1]).toBe("2026-11-24");
    expect([...days].sort().reverse()).toEqual(days);
  });
});

// Whole-history reads over a socket, on a busy (niced) box: a longer timeout.
describe("the page's read over gRPC (loopback)", { timeout: 30_000 }, () => {
  let stop: () => void;
  let searches: Parameters<typeof closes.fetchClosesByTicker>[1];

  beforeAll(async () => {
    const { server, port } = await startServer("127.0.0.1:0", store);
    stop = () => server.forceShutdown();
    const addr = `127.0.0.1:${port}`;
    searches = {
      security: closes.createSecuritySearch(addr),
      price: closes.createPriceSearch(addr),
    };
  });
  afterAll(() => stop?.());

  test("fetchClosesByTicker reads SPY's whole history, oldest first", async () => {
    const rows = await closes.fetchClosesByTicker("SPY", searches);
    expect(rows).toHaveLength(SPY.rows);
    expect(rows[0].date).toBe(SPY.first.asOf.slice(0, 10));
    expect(rows[rows.length - 1]).toEqual({
      date: SPY.last.asOf.slice(0, 10),
      close: Number(SPY.last.price),
    });
  });

  test("readAllPrices pages back in date windows when a batch fills", async () => {
    const rows = await closes.readAllPrices(searches!.price, spyFilter(), new Date(), 3_000);
    expect(rows).toHaveLength(SPY.rows);
  });

  test("the page's load: XLK ÷ SPY drawdown up to the latest shared close", async () => {
    const xlk = await closes.fetchClosesByTicker("XLK", searches);
    expect(xlk).toHaveLength(XLK.rows);
    const data = await loadFreeTechVsSp500((t) => closes.fetchClosesByTicker(t, searches));
    expect(data.ok).toBe(true);
    if (!data.ok) return;
    expect(data.data.latest.date).toBe(XLK.last.asOf.slice(0, 10));
    expect(data.data.series.at(-1)).toEqual([data.data.latest.date, data.data.latest.dd]);
    expect(data.data.troughs.length).toBeGreaterThan(0);
  });

  test("an unknown ticker gives no closes", async () => {
    expect(await closes.fetchClosesByTicker("NOPE", searches)).toEqual([]);
  });
});
