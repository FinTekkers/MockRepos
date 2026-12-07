// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's read over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows. Adapted from fx-forwards (sigma-moves).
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
import { SOFR_ID } from "../../web/src/lib/server/sofr";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const SOFR = index.series[SOFR_ID];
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
  test("the SOFR series (SOFR_SERIES = 35) is recorded", () => {
    expect(Object.keys(index.series)).toEqual([SOFR_ID]);
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines.map((l) => l.productType)).toEqual([35]);
    expect(uuidOf(store.securities[0].getUuid())).toBe(lines[0].uuid);
  });

  test("each line's readable fields agree with its proto", () => {
    const lines = readLines(join(DATA_DIR, SOFR.file));
    expect(lines).toHaveLength(SOFR.rows);
    expect(store.prices).toHaveLength(SOFR.rows);
    lines.forEach((l, i) => {
      const p = store.prices[i];
      expect(timestampMillis(p.getAsOf())).toBe(Date.parse(l.asOf));
      expect(decimalString(p.getPrice())).toBe(l.price);
      expect(uuidOf(p.getSecurity()?.getUuid())).toBe(SOFR.securityUuid);
    });
  });

  test("501 fixings, 2 Dec 2024 to 4 Dec 2026", () => {
    expect(SOFR.rows).toBe(501);
    expect(SOFR.first).toEqual({ asOf: "2024-12-02T05:00:00Z", price: "4.64" });
    expect(SOFR.last).toEqual({ asOf: "2026-12-04T05:00:00Z", price: "3.91" });
  });
});

describe("Security.Search", () => {
  test("finds SOFR by SERIES_ID", () => {
    const [sofr] = securitySearch(
      store,
      closes.securitySearchRequest("SOFR", IdentifierTypeProto.SERIES_ID)
    );
    expect(sofr.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([SOFR.securityUuid]);
  });

  test("the identifier type must match too", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest("SOFR"));
    expect(r.getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT, as on ledger-service", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
  });

  test("a timestamp without a time zone is INVALID_ARGUMENT", () => {
    const req = closes.securitySearchRequest("SOFR", IdentifierTypeProto.SERIES_ID);
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("no limit: the default 1,000 with its warning; all 501 fit, newest first", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(filterFor(SOFR));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(501);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
    expect(r.getTruncated()).toBe(false);
    expect(day(r.getPriceResponseList()[0])).toBe("2026-12-04");
  });

  test("a small limit truncates and sets row_cap", () => {
    const req = closes.priceSearchRequest(filterFor(SOFR), 10, Math.ceil(Date.now() / 1000));
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(10);
    expect([r.getTruncated(), r.getRowCap()]).toEqual([true, 10]);
  });

  test("date_range is inclusive at both ends", () => {
    const req = closes.priceSearchRequest(
      filterFor(SOFR),
      100,
      Date.UTC(2026, 10, 30, 5) / 1000,
      Date.UTC(2026, 10, 24, 5) / 1000
    );
    const days = priceSearch(store, req)[0].getPriceResponseList().map(day);
    expect(days).toEqual(["2026-11-30", "2026-11-27", "2026-11-25", "2026-11-24"]);
  });

  test("an unsupported filter is rejected, never ignored", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(
      closes.securitySearchRequest("SOFR", IdentifierTypeProto.SERIES_ID).getSearchSecurityInput()!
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

  test("SOFR fixings stamped at 04:00/05:00 UTC keep their New York date", async () => {
    const rows = await closes.fetchClosesByIdentifier(SOFR_ID, IdentifierTypeProto.SERIES_ID, searches);
    expect(rows).toHaveLength(SOFR.rows);
    expect(rows[0]).toEqual({ date: "2024-12-02", close: 4.64 });
    expect(rows.find((r) => r.date === "2026-10-09")?.close).toBe(3.87);
  });

  test("an unknown identifier gives no closes", async () => {
    expect(await closes.fetchClosesByIdentifier("EFFR", IdentifierTypeProto.SERIES_ID, searches)).toEqual([]);
  });

  test("an error from the server reaches the client as a gRPC status", async () => {
    await expect(searches.security(new QuerySecurityRequestProto())).rejects.toMatchObject({
      code: status.INVALID_ARGUMENT,
    });
  });
});
