// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's read over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows. Adapted from fx-forwards (itself from sigma-moves).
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
import { FX_PAIRS } from "../../web/src/lib/server/reval";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const EURUSD = index.series["EUR/USD"];
const USDJPY = index.series["USD/JPY"];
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
  test("six FX pairs (FX_SPOT = 41), copied from fx-forwards/data", () => {
    expect(Object.keys(index.series).sort()).toEqual([...FX_PAIRS].sort());
    expect(index.copiedFrom.project).toBe("fx-forwards/data");
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines.map((l) => l.productType)).toEqual([41, 41, 41, 41, 41, 41]);
    for (const s of store.securities) {
      expect(uuidOf(s.getUuid())).toBe(lines.find((l) => l.uuid === uuidOf(s.getUuid()))?.uuid);
    }
  });

  test("each line's readable fields agree with its proto", () => {
    for (const id of Object.keys(index.series)) {
      const meta = index.series[id];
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
        expect(p, `${id} ${l.asOf}`).toBeDefined();
        expect(decimalString(p!.getPrice())).toBe(l.price);
      }
    }
  });

  test("each FX pair has 249 closes, 14 Oct 2025 to 9 Oct 2026 (the FX loader stopped then)", () => {
    for (const id of FX_PAIRS) {
      expect(index.series[id].rows).toBe(249);
      expect(index.series[id].first.asOf).toBe("2025-10-14T00:00:00Z");
      expect(index.series[id].last.asOf).toBe("2026-10-09T00:00:00Z");
    }
  });
});

describe("Security.Search", () => {
  test("finds an FX pair by EXCH_TICKER", () => {
    const [fx] = securitySearch(store, closes.securitySearchRequest("EUR/USD"));
    expect(fx.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([EURUSD.securityUuid]);
    const [jpy] = securitySearch(store, closes.securitySearchRequest("USD/JPY"));
    expect(jpy.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([USDJPY.securityUuid]);
  });

  test("the identifier type must match too", () => {
    const [r] = securitySearch(
      store,
      closes.securitySearchRequest("EUR/USD", IdentifierTypeProto.SERIES_ID)
    );
    expect(r.getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT, as on ledger-service", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
  });

  test("a timestamp without a time zone is INVALID_ARGUMENT", () => {
    const req = closes.securitySearchRequest("EUR/USD");
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("no limit: the default 1,000 with its warning; all 249 fit, newest first", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(filterFor(EURUSD));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(249);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
    expect(r.getTruncated()).toBe(false);
    expect(day(r.getPriceResponseList()[0])).toBe("2026-10-09");
  });

  test("a small limit truncates and sets row_cap", () => {
    const req = closes.priceSearchRequest(filterFor(USDJPY), 10, Math.ceil(Date.now() / 1000));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(10);
    expect([r.getTruncated(), r.getRowCap()]).toEqual([true, 10]);
  });

  test("date_range is inclusive at both ends", () => {
    const req = closes.priceSearchRequest(
      filterFor(EURUSD),
      100,
      Date.UTC(2026, 9, 9) / 1000,
      Date.UTC(2026, 9, 5) / 1000
    );
    const days = priceSearch(store, req)[0].getPriceResponseList().map(day);
    expect(days).toEqual(["2026-10-09", "2026-10-08", "2026-10-07", "2026-10-06", "2026-10-05"]);
  });

  test("an unsupported filter is rejected, never ignored", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(
      closes.securitySearchRequest("EUR/USD").getSearchSecurityInput()!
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

  test("fetchClosesByIdentifier reads EUR/USD's 249 closes, oldest first", async () => {
    const rows = await closes.fetchClosesByIdentifier("EUR/USD", IdentifierTypeProto.EXCH_TICKER, searches);
    expect(rows).toHaveLength(249);
    expect(rows[0].date).toBe("2025-10-14");
    expect(rows[rows.length - 1]).toEqual({ date: "2026-10-09", close: Number(EURUSD.last.price) });
  });

  test("USD/JPY comes back as quoted (JPY per USD), not inverted", async () => {
    const rows = await closes.fetchClosesByIdentifier("USD/JPY", IdentifierTypeProto.EXCH_TICKER, searches);
    expect(rows.find((r) => r.date === "2026-10-09")?.close).toBe(158.34);
  });

  test("an unknown identifier gives no closes", async () => {
    expect(await closes.fetchClosesByIdentifier("EUR/XXX", IdentifierTypeProto.EXCH_TICKER, searches)).toEqual([]);
  });

  test("an error from the server reaches the client as a gRPC status", async () => {
    await expect(searches.security(new QuerySecurityRequestProto())).rejects.toMatchObject({
      code: status.INVALID_ARGUMENT,
    });
  });
});
