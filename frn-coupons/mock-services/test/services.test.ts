// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's read over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows. Adapted from fx-revaluation / fx-forwards (itself from sigma-moves).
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
import { FRN_CUSIPS, INDEX_ID, TREASURY_FRN, T_BILL_13_WEEK_SERIES, frnFromProto } from "../../web/src/lib/server/frn";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const SERIES = index.series[INDEX_ID];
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
  test("eight TREASURY_FRN securities and the T_BILL_13_WEEK_SERIES are recorded", () => {
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines.map((l) => l.identifier)).toEqual([...FRN_CUSIPS, INDEX_ID]);
    expect(lines.map((l) => l.productType)).toEqual([...FRN_CUSIPS.map(() => TREASURY_FRN), T_BILL_13_WEEK_SERIES]);
    expect(store.securities.map((s) => uuidOf(s.getUuid()))).toEqual(lines.map((l) => l.uuid));
    expect(Object.keys(index.frns)).toEqual([...FRN_CUSIPS]);
  });

  test("each fixing line's readable fields agree with its proto", () => {
    const lines = readLines(join(DATA_DIR, SERIES.file));
    expect(lines).toHaveLength(SERIES.rows);
    expect(store.prices).toHaveLength(SERIES.rows);
    const byAsOf = new Map(store.prices.map((p) => [timestampMillis(p.getAsOf()), p] as const));
    for (const l of lines) {
      const p = byAsOf.get(Date.parse(l.asOf));
      expect(p, l.asOf).toBeDefined();
      expect(decimalString(p!.getPrice())).toBe(l.price);
      expect(uuidOf(p!.getSecurity()?.getUuid())).toBe(SERIES.securityUuid);
    }
  });

  test("the index's spread summary agrees with each FRN proto", () => {
    for (const s of store.securities.slice(0, FRN_CUSIPS.length)) {
      const cusip = s.getIdentifiersList()[0].getIdentifierValue();
      expect(frnFromProto(cusip, s).spread * 100).toBeCloseTo(Number(index.frns[cusip].spreadPct), 12);
    }
  });

  test("fixings are weekly auctions (6–8 days apart), 2 Dec 2024 to 30 Nov 2026", () => {
    const days = store.prices.map(day).sort();
    expect([days[0], days[days.length - 1]]).toEqual(["2024-12-02", "2026-11-30"]);
    for (let i = 1; i < days.length; i++) {
      const gap = (Date.parse(days[i]) - Date.parse(days[i - 1])) / 86_400_000;
      expect(gap, days[i]).toBeGreaterThanOrEqual(6);
      expect(gap, days[i]).toBeLessThanOrEqual(8);
    }
  });
});

describe("Security.Search", () => {
  test("finds an FRN by CUSIP and the series by SERIES_ID", () => {
    const [frn] = securitySearch(store, closes.securitySearchRequest("91282CNQ0", IdentifierTypeProto.CUSIP));
    expect(frn.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([index.frns["91282CNQ0"].uuid]);
    const [series] = securitySearch(store, closes.securitySearchRequest(INDEX_ID, IdentifierTypeProto.SERIES_ID));
    expect(series.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([SERIES.securityUuid]);
  });

  test("the identifier type must match too", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest("91282CNQ0", IdentifierTypeProto.SERIES_ID));
    expect(r.getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT, as on ledger-service", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
  });

  test("a timestamp without a time zone is INVALID_ARGUMENT", () => {
    const req = closes.securitySearchRequest(INDEX_ID, IdentifierTypeProto.SERIES_ID);
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("no limit: the default 1,000 with its warning; all 105 fit, newest first", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(filterFor(SERIES));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(105);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
    expect(day(r.getPriceResponseList()[0])).toBe("2026-11-30");
  });

  test("a small limit truncates and sets row_cap", () => {
    const req = closes.priceSearchRequest(filterFor(SERIES), 10, Math.ceil(Date.now() / 1000));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(10);
    expect([r.getTruncated(), r.getRowCap()]).toEqual([true, 10]);
  });

  test("date_range is inclusive at both ends", () => {
    const req = closes.priceSearchRequest(
      filterFor(SERIES),
      100,
      Date.UTC(2026, 9, 26, 4) / 1000,
      Date.UTC(2026, 9, 13, 4) / 1000
    );
    const days = priceSearch(store, req)[0].getPriceResponseList().map(day);
    expect(days).toEqual(["2026-10-26", "2026-10-19", "2026-10-13"]);
  });

  test("an unsupported filter is rejected, never ignored", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(
      closes.securitySearchRequest(INDEX_ID).getSearchSecurityInput()!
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

  test("fetchClosesByIdentifier reads the 105 fixings, oldest first, on their New York dates", async () => {
    const rows = await closes.fetchClosesByIdentifier(INDEX_ID, IdentifierTypeProto.SERIES_ID, searches);
    expect(rows).toHaveLength(105);
    expect(rows[0].date).toBe("2024-12-02");
    expect(rows.find((r) => r.date === "2026-07-27")?.close).toBe(3.815);
    expect(rows[rows.length - 1]).toEqual({ date: "2026-11-30", close: Number(SERIES.last.price) });
  });

  test("an unknown identifier gives no closes", async () => {
    expect(await closes.fetchClosesByIdentifier("NOPE", IdentifierTypeProto.SERIES_ID, searches)).toEqual([]);
  });

  test("an error from the server reaches the client as a gRPC status", async () => {
    await expect(searches.security(new QuerySecurityRequestProto())).rejects.toMatchObject({
      code: status.INVALID_ARGUMENT,
    });
  });
});
