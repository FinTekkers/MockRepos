// The mock RPCs over the recorded data. Most tests call the services
// in-process (no socket); the last block runs the page's reads over gRPC
// against a mock server on an ephemeral loopback port, the one network
// path the project allows. Adapted from yield-curve.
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
  isinSearchRequest,
  pricesOnDateRequest,
  productTypeSearchRequest,
  securityPricesRequest,
  type Searches,
} from "../../web/src/lib/server/grpc";
import {
  BOND_ISIN,
  HISTORY_FROM,
  HISTORY_TO,
  loadBond,
  loadCloses,
  loadPrices,
  loadTreasuries,
  toCorporateBond,
  toTreasury,
} from "../../web/src/lib/server/spreads";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const uuidOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString();
const BOND_UUID = "0a231ac1-55dd-4005-8b0d-5f315daf033f";

function code(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof MockError ? e.code : -1;
  }
  return undefined;
}

describe("data/", () => {
  test("the bond first, then 77 Treasuries; summaries agree with the protos", () => {
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines).toHaveLength(index.securities.rows);
    expect(lines).toHaveLength(78);
    const bond = toCorporateBond(store.securities[0])!;
    expect([bond.uuid, bond.isin, bond.coupon, bond.maturityDate]).toEqual([
      lines[0].uuid,
      lines[0].isin,
      lines[0].coupon,
      lines[0].maturityDate,
    ]);
    for (const [i, s] of store.securities.slice(1).entries()) {
      const t = toTreasury(s)!;
      const l = lines[i + 1];
      expect([t.uuid, t.cusip, t.coupon, t.issueDate, t.maturityDate]).toEqual([
        l.uuid,
        l.cusip,
        l.coupon,
        l.issueDate,
        l.maturityDate,
      ]);
    }
  });

  test("each price line's readable fields agree with its proto", () => {
    const lines = [
      ...readLines(join(DATA_DIR, "prices", "bond.jsonl")),
      ...readLines(join(DATA_DIR, "prices", "treasuries.jsonl")),
    ];
    expect(lines).toHaveLength(index.bond.closes + index.prices.treasuryRows);
    expect(store.prices).toHaveLength(lines.length);
    store.prices.forEach((p, i) => {
      expect(uuidOf(p.getSecurity()?.getUuid())).toBe(lines[i].uuid);
      expect(Date.parse(lines[i].asOf)).toBe(timestampMillis(p.getAsOf()));
      expect(decimalString(p.getPrice())).toBe(lines[i].price);
    });
  });

  test("every price belongs to a recorded security; 65 bond closes, 27 Aug to 25 Nov", () => {
    const known = new Set(store.securities.map((s) => uuidOf(s.getUuid())));
    expect(store.prices.every((p) => known.has(uuidOf(p.getSecurity()?.getUuid())))).toBe(true);
    const bondDays = store.prices
      .filter((p) => uuidOf(p.getSecurity()?.getUuid()) === BOND_UUID)
      .map((p) => new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10));
    expect(bondDays).toHaveLength(65);
    expect([bondDays[0], bondDays.at(-1)]).toEqual(["2026-08-27", "2026-11-25"]);
  });
});

describe("Security.Search", () => {
  test("IDENTIFIER EQUALS the ISIN finds the bond only", () => {
    const [r] = securitySearch(store, isinSearchRequest(BOND_ISIN));
    expect(r.getSecurityResponseList().map((s) => uuidOf(s.getUuid()))).toEqual([BOND_UUID]);
    expect(securitySearch(store, isinSearchRequest("US0000000000"))[0].getSecurityResponseList()).toEqual([]);
  });

  test("PRODUCT_TYPE EQUALS matches the ProductTypeProto name", () => {
    const counts = ["TBILL", "TREASURY_NOTE", "TREASURY_BOND"].map(
      (t) => securitySearch(store, productTypeSearchRequest(t as "TBILL"))[0].getSecurityResponseList().length
    );
    expect(counts.reduce((a, b) => a + b)).toBe(77);
    expect(counts.every((c) => c > 0)).toBe(true);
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
    const req = isinSearchRequest(BOND_ISIN);
    req.getAsOf()!.setTimeZone("");
    expect(code(() => securitySearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("SECURITY_ID over the window: the bond's 65 closes, newest first", () => {
    const [r] = priceSearch(store, securityPricesRequest(BOND_UUID, HISTORY_FROM, HISTORY_TO));
    const list = r.getPriceResponseList();
    expect(list).toHaveLength(65);
    expect(decimalString(list[0].getPrice())).toBe("81.744");
    expect(timestampMillis(list[0].getAsOf())).toBe(Date.parse("2026-11-25T00:00:00Z"));
  });

  test("one date's range: the Treasury benchmarks that day (13, plus duplicate listings)", () => {
    const [r] = priceSearch(store, pricesOnDateRequest("2026-11-24"));
    const list = r.getPriceResponseList().filter((p) => uuidOf(p.getSecurity()?.getUuid()) !== BOND_UUID);
    expect(list).toHaveLength(13);
    expect(r.getTruncated()).toBe(false);
  });

  test("no limit: the default 1,000 with its warning", () => {
    const [r] = priceSearch(store, pricesOnDateRequest("2026-11-25").setLimit(0));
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

  test("loadBond reads the CoreWeave notes by ISIN", async () => {
    expect(await loadBond(searches)).toEqual({
      uuid: BOND_UUID,
      isin: BOND_ISIN,
      name: "CoreWeave 9.25% Senior Notes due 2030",
      issuer: "CoreWeave, Inc.",
      coupon: 9.25,
      datedDate: "2025-05-27",
      maturityDate: "2030-06-01",
      faceValue: 1000,
    });
  });

  test("loadCloses returns the closes oldest first", async () => {
    const closes = await loadCloses(BOND_UUID, searches);
    expect(closes).toHaveLength(65);
    expect(closes[0]).toEqual({ date: "2026-08-27", price: 94.641 });
    expect(closes.at(-1)).toEqual({ date: "2026-11-25", price: 81.744 });
  });

  test("loadTreasuries and loadPrices: 25 Nov 10Y at 101.4375 (as in yield-curve)", async () => {
    const all = await loadTreasuries(searches);
    expect(all).toHaveLength(77);
    const ten = all.find((t) => t.cusip === "91282CRX1")!;
    const d = await loadPrices("2026-11-25", new Set(all.map((t) => t.uuid)), searches);
    expect(d.quotes.find((q) => q.uuid === ten.uuid)?.price).toBe(101.4375);
    expect(d.quotes.some((q) => q.uuid === BOND_UUID)).toBe(false);
  });

  test("an error from the server reaches the client as a gRPC status", async () => {
    await expect(searches.security(new QuerySecurityRequestProto())).rejects.toMatchObject({
      code: status.INVALID_ARGUMENT,
    });
  });
});
