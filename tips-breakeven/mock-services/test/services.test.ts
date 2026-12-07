// The mock RPCs over the recorded data, in-process (no socket). The page's
// read over loopback gRPC is web/src/tests/page-load.test.ts.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { status } from "@grpc/grpc-js";
import { describe, expect, test } from "vitest";
import {
  FieldProto,
  PositionFilter,
  PositionFilterOperator,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  UUID,
  ZonedDateTime,
  decimalString,
  localDateString,
  stampOwn,
  timestampMillis,
} from "../../shared/ledger";
import { DATA_DIR, loadStore, readLines } from "../src/store";
import { DEFAULT_LIMIT, MockError, priceSearch, securitySearch } from "../src/services";
import { PRICE_DATE, pricesOnDateRequest, securitiesRequest } from "../../web/src/lib/server/breakeven";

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

function securityRequest(build: (f: InstanceType<typeof PositionFilter>) => void) {
  const f = new PositionFilter();
  build(f);
  const r = new QuerySecurityRequestProto();
  stampOwn(r);
  r.setAsOf(ZonedDateTime.now().toProto());
  r.setSearchSecurityInput(f.toProto());
  return r;
}
const found = (r: ReturnType<typeof securitySearch>) => r.flatMap((x) => x.getSecurityResponseList());

describe("data/", () => {
  test("53 TIPS, 244 notes, 113 bonds and the CPI-U series", () => {
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    const count = (t: number) => lines.filter((l) => l.productType === t).length;
    expect([count(4), count(2), count(3), count(34)]).toEqual([53, 244, 113, 1]);
    expect(index.securities).toEqual({ TIPS: 53, NOTE: 244, BOND: 113, CPI: 1 });
  });

  test("security lines' readable fields agree with their protos", () => {
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(store.securities).toHaveLength(lines.length);
    store.securities.forEach((s, i) => {
      expect(uuidOf(s.getUuid())).toBe(lines[i].uuid);
      expect(s.getProductType()).toBe(lines[i].productType);
      expect(localDateString(s.getBondDetails()?.getMaturityDate()) ?? null).toBe(lines[i].maturity);
    });
  });

  test("price lines' readable fields agree with their protos", () => {
    const lines = [
      ...readLines(join(DATA_DIR, `prices/fedinvest-${PRICE_DATE}.jsonl`)),
      ...readLines(join(DATA_DIR, "prices/CPI-U.jsonl")),
    ];
    expect(lines).toHaveLength(406 + 45);
    const byKey = new Map(
      store.prices.map((p) => [`${uuidOf(p.getSecurity()?.getUuid())}|${timestampMillis(p.getAsOf())}`, p])
    );
    for (const l of lines) {
      const p = byKey.get(`${l.securityUuid}|${Date.parse(l.asOf)}`);
      expect(p, l.asOf).toBeDefined();
      expect(decimalString(p!.getPrice())).toBe(l.price);
    }
  });
});

describe("Security.Search", () => {
  test("PRODUCT_TYPE + MATURITY_DATE > price date: the page's three requests", () => {
    expect(found(securitySearch(store, securitiesRequest("TIPS", PRICE_DATE)))).toHaveLength(53);
    expect(found(securitySearch(store, securitiesRequest("NOTE", PRICE_DATE)))).toHaveLength(244);
    expect(found(securitySearch(store, securitiesRequest("BOND", PRICE_DATE)))).toHaveLength(113);
  });

  test("MATURITY_DATE comparisons, as ledger-service", () => {
    const req = (op: number, d: Date) =>
      securityRequest((f) => {
        f.addEqualsStringFilter(FieldProto.PRODUCT_TYPE, "TIPS");
        f.addFilter(FieldProto.MATURITY_DATE, op, d);
      });
    const O = PositionFilterOperator;
    const jan36 = new Date(2036, 0, 15);
    expect(found(securitySearch(store, req(O.EQUALS, jan36))).map((s) => localDateString(s.getBondDetails()?.getMaturityDate()))).toEqual(["2036-01-15"]);
    const before = found(securitySearch(store, req(O.LESS_THAN, jan36))).length;
    const onOrAfter = found(securitySearch(store, req(O.MORE_THAN_OR_EQUALS, jan36))).length;
    expect(before + onOrAfter).toBe(53);
  });

  test("an unknown product type matches nothing; LIKE-style operators are UNIMPLEMENTED", () => {
    expect(found(securitySearch(store, securityRequest((f) => f.addEqualsStringFilter(FieldProto.PRODUCT_TYPE, "NOPE"))))).toEqual([]);
    const bad = securityRequest((f) =>
      f.addFilter(FieldProto.PRODUCT_TYPE, PositionFilterOperator.MORE_THAN, undefined, "TIPS")
    );
    expect(code(() => securitySearch(store, bad))).toBe(status.UNIMPLEMENTED);
  });

  test("an empty request is INVALID_ARGUMENT", () => {
    expect(code(() => securitySearch(store, new QuerySecurityRequestProto()))).toBe(status.INVALID_ARGUMENT);
  });
});

describe("Price.Search", () => {
  test("every price on the price date, no security filter", () => {
    const [r] = priceSearch(store, pricesOnDateRequest(PRICE_DATE));
    expect(r.getPriceResponseList()).toHaveLength(406);
    expect(r.getTruncated()).toBe(false);
    expect(r.getErrorsOrWarnings()).toBeUndefined();
  });

  test("a day with no recorded prices returns none", () => {
    const [r] = priceSearch(store, pricesOnDateRequest("2026-11-24"));
    expect(r.getPriceResponseList()).toEqual([]);
  });

  test("no limit: the default 1,000 with its warning", () => {
    const req = pricesOnDateRequest(PRICE_DATE).setLimit(0);
    const [r] = priceSearch(store, req);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      `Results limited to ${DEFAULT_LIMIT} records`
    );
  });

  test("a small limit truncates and sets row_cap", () => {
    const [r] = priceSearch(store, pricesOnDateRequest(PRICE_DATE).setLimit(10));
    expect(r.getPriceResponseList()).toHaveLength(10);
    expect(r.getTruncated()).toBe(true);
    expect(r.getRowCap()).toBe(10);
  });

  test("an unsupported filter is INVALID_ARGUMENT", () => {
    const f = new PositionFilter().addEqualsStringFilter(FieldProto.ASSET_CLASS, "RATES");
    const req = new QueryPriceRequestProto().setSearchPriceInput(f.toProto());
    expect(code(() => priceSearch(store, req))).toBe(status.INVALID_ARGUMENT);
  });
});
