// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's reads over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows. MockRepos collateral-margin: copied from
// yield-curve; counts and the sample security changed for the 12-bond pool.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { status } from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  FieldProto,
  PositionFilter,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  UUID,
  decimalString,
  timestampMillis,
} from "../../shared/ledger";
import { DATA_DIR, loadStore, readLines } from "../src/store";
import { DEFAULT_LIMIT, MockError, priceSearch, securitySearch } from "../src/services";
import { startServer } from "../src/server";
import {
  createPriceSearch,
  createSecuritySearch,
  pricesOnDateRequest,
  productTypeSearchRequest,
  type Searches,
} from "../../web/src/lib/server/grpc";
import { MARGIN_DATES, loadAgreements, loadPrices, loadTreasuries, toTreasury } from "../../web/src/lib/server/treasuries";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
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
  test("the 12 pool Treasuries (TBILL 1, NOTE 2, BOND 3), each a usable Treasury", () => {
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines).toHaveLength(index.securities.rows);
    expect(lines).toHaveLength(12);
    expect(new Set(lines.map((l) => l.productType))).toEqual(new Set([1, 2, 3]));
    for (const [i, s] of store.securities.entries()) {
      const t = toTreasury(s)!;
      expect(t).not.toBeNull();
      expect([t.uuid, t.cusip, t.coupon, t.issueDate, t.maturityDate]).toEqual([
        lines[i].uuid,
        lines[i].cusip,
        lines[i].coupon,
        lines[i].issueDate,
        lines[i].maturityDate,
      ]);
    }
  });

  test("every CUSIP posted in data/agreements.json is recorded, and nothing else", () => {
    const posted = new Set(loadAgreements().flatMap((a) => a.collateral.map((c) => c.cusip)));
    expect(new Set(store.securities.map((s) => toTreasury(s)!.cusip))).toEqual(posted);
  });

  test("each price line's readable fields agree with its proto", () => {
    for (const date of MARGIN_DATES) {
      const lines = readLines(join(DATA_DIR, index.dates[date].file));
      expect(lines).toHaveLength(index.dates[date].rows);
      const protos = store.prices.filter(
        (p) => new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10) === date
      );
      expect(protos).toHaveLength(lines.length);
      protos.forEach((p, i) => {
        expect(uuidOf(p.getSecurity()?.getUuid())).toBe(lines[i].uuid);
        expect(Date.parse(lines[i].asOf)).toBe(timestampMillis(p.getAsOf()));
        expect(decimalString(p.getPrice())).toBe(lines[i].price);
      });
    }
  });

  test("every price belongs to a recorded security", () => {
    const known = new Set(store.securities.map((s) => uuidOf(s.getUuid())));
    expect(store.prices.every((p) => known.has(uuidOf(p.getSecurity()?.getUuid())))).toBe(true);
  });
});

describe("Security.Search", () => {
  test("PRODUCT_TYPE EQUALS matches the ProductTypeProto name", () => {
    const counts = ["TBILL", "TREASURY_NOTE", "TREASURY_BOND"].map(
      (t) => securitySearch(store, productTypeSearchRequest(t as "TBILL"))[0].getSecurityResponseList().length
    );
    expect(counts.reduce((a, b) => a + b)).toBe(12);
    expect(counts.every((c) => c > 0)).toBe(true);
  });

  test("an unknown product type finds nothing", () => {
    const filter = new PositionFilter().addEqualsStringFilter(FieldProto.PRODUCT_TYPE, "TIPS");
    const req = productTypeSearchRequest("TBILL").setSearchSecurityInput(filter.toProto());
    expect(securitySearch(store, req)[0].getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT, as on ledger-service", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
  });

  test("an unimplemented filter is rejected, never ignored", () => {
    const filter = new PositionFilter().addEqualsStringFilter(FieldProto.TENOR, "10Y");
    const req = productTypeSearchRequest("TBILL").setSearchSecurityInput(filter.toProto());
    expect(code(() => securitySearch(store, req))).toBe(status.UNIMPLEMENTED);
  });

  test("a timestamp without a time zone is INVALID_ARGUMENT", () => {
    const req = productTypeSearchRequest("TBILL");
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("a margin date's date_range returns that day's prices, all of them", () => {
    const [r] = priceSearch(store, pricesOnDateRequest("2026-11-25"));
    expect(r.getPriceResponseList()).toHaveLength(12);
    expect(r.getTruncated()).toBe(false);
    expect(r.getErrorsOrWarnings()).toBeUndefined();
  });

  test("a day with nothing recorded returns nothing", () => {
    expect(priceSearch(store, pricesOnDateRequest("2026-11-20"))[0].getPriceResponseList()).toEqual([]);
  });

  test("no limit: the default 1,000 with its warning", () => {
    const req = pricesOnDateRequest("2026-11-25").setLimit(0);
    const [r] = priceSearch(store, req);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
  });

  test("a small limit truncates and sets row_cap", () => {
    const [r] = priceSearch(store, pricesOnDateRequest("2026-11-18").setLimit(5));
    expect(r.getPriceResponseList()).toHaveLength(5);
    expect([r.getTruncated(), r.getRowCap()]).toEqual([true, 5]);
  });

  test("an unsupported filter is rejected", () => {
    const req = new QueryPriceRequestProto().setSearchPriceInput(
      productTypeSearchRequest("TBILL").getSearchSecurityInput()!
    );
    expect(code(() => priceSearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("the page's reads over gRPC (loopback)", () => {
  let stop: () => void;
  let searches: Searches;

  beforeAll(async () => {
    const { server, port } = await startServer("127.0.0.1:0", store);
    stop = () => server.forceShutdown();
    const addr = `127.0.0.1:${port}`;
    searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  });
  afterAll(() => stop?.());

  test("loadTreasuries reads all three product types", async () => {
    const all = await loadTreasuries(searches);
    expect(all).toHaveLength(12);
    expect(all.find((t) => t.cusip === "91282CKR1")).toMatchObject({
      kind: "note",
      coupon: 4.5,
      issueDate: "2024-05-15",
      maturityDate: "2027-05-15",
    });
  });

  test("loadPrices keeps the known securities' prices on the date", async () => {
    const known = new Set(store.securities.map((s) => uuidOf(s.getUuid())!));
    const prices = await loadPrices("2026-11-25", known, searches);
    expect(prices.size).toBe(12);
    const note = store.securities.find((s) => toTreasury(s)!.cusip === "91282CKR1")!;
    expect(prices.get(uuidOf(note.getUuid())!)).toBe("100.0625");
  });

  test("an error from the server reaches the client as a gRPC status", async () => {
    await expect(searches.security(new QuerySecurityRequestProto())).rejects.toMatchObject({
      code: status.INVALID_ARGUMENT,
    });
  });
});
