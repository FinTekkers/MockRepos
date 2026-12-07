// The mock RPCs over the recorded data, in-process (no socket). The page's
// read over loopback gRPC is web/src/tests/page-load.test.ts.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { status } from "@grpc/grpc-js";
import { describe, expect, test } from "vitest";
import {
  FieldProto,
  IdentifierTypeProto,
  PositionFilter,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  UUID,
  decimalString,
  timestampMillis,
} from "../../shared/ledger";
import { DATA_DIR, loadStore, readLines } from "../src/store";
import { DEFAULT_LIMIT, MockError, priceSearch, securitySearch } from "../src/services";
import * as closes from "../../web/src/lib/server/closes";
import { CPI_SERIES_ID } from "../../web/src/lib/server/cpi";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const CPI = index.series[CPI_SERIES_ID];
const uuidOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString();
const nowS = () => Math.ceil(Date.now() / 1000);

function code(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof MockError ? e.code : -1;
  }
  return undefined;
}

describe("data/", () => {
  test("one CPI_SERIES (34) security and 1,365 monthly levels", () => {
    const [line] = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(line.productType).toBe(34);
    expect(uuidOf(store.securities[0].getUuid())).toBe(line.uuid);
    expect(CPI.rows).toBe(1365);
    expect(store.prices).toHaveLength(1365);
  });

  test("each price line's readable fields agree with its proto", () => {
    const lines = readLines(join(DATA_DIR, CPI.file));
    const byAsOf = new Map(store.prices.map((p) => [timestampMillis(p.getAsOf()), p] as const));
    for (const l of lines) {
      const p = byAsOf.get(Date.parse(l.asOf));
      expect(p, l.asOf).toBeDefined();
      expect(decimalString(p!.getPrice())).toBe(l.price);
      expect(uuidOf(p!.getSecurity()?.getUuid())).toBe(CPI.securityUuid);
    }
  });
});

describe("Security.Search", () => {
  test("finds CPI-U NSA by SERIES_ID", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest(CPI_SERIES_ID, IdentifierTypeProto.SERIES_ID));
    expect(r.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([CPI.securityUuid]);
  });

  test("the identifier type must match; an empty request is INVALID_ARGUMENT", () => {
    const [r] = securitySearch(store, closes.securitySearchRequest(CPI_SERIES_ID));
    expect(r.getSecurityResponseList()).toEqual([]);
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  const filter = () => closes.securityIdFilter(CPI.securityUuid);

  test("no limit: 1,000 newest with the warning, truncated", () => {
    const [r] = priceSearch(store, new QueryPriceRequestProto().setSearchPriceInput(filter()));
    expect(r.getPriceResponseList()).toHaveLength(DEFAULT_LIMIT);
    expect(r.getTruncated()).toBe(true);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
    expect(decimalString(r.getPriceResponseList()[0].getPrice())).toBe("337.511");
  });

  test("the page's limit (10,000) returns the whole history", () => {
    const [r] = priceSearch(store, closes.priceSearchRequest(filter(), closes.MAX_SEARCH_RESULTS, nowS()));
    expect(r.getPriceResponseList()).toHaveLength(1365);
    expect(r.getTruncated()).toBe(false);
  });

  test("a date range is inclusive: calendar 2022 is 12 months", () => {
    const req = closes.priceSearchRequest(
      filter(),
      100,
      Date.parse("2022-12-31T23:59:59Z") / 1000,
      Date.parse("2022-01-01T00:00:00Z") / 1000
    );
    const [r] = priceSearch(store, req);
    expect(r.getPriceResponseList()).toHaveLength(12);
  });

  test("readAllPrices pages through windows with a small cap", async () => {
    const search: closes.PriceSearch = async (req) => priceSearch(store, req);
    const all = await closes.readAllPrices(search, filter(), new Date(), 500);
    expect(all).toHaveLength(1365);
  });

  test("an unsupported filter is INVALID_ARGUMENT", () => {
    const f = new PositionFilter().addEqualsStringFilter(FieldProto.ASSET_CLASS, "RATES");
    const req = new QueryPriceRequestProto().setSearchPriceInput(f.toProto());
    expect(code(() => priceSearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});
