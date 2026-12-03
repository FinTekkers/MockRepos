// The mock RPCs over the recorded data, in-process (no socket). The
// strongest checks replay the page's own recorded requests: every search
// the live load made (data/transcript.jsonl) must get the same rows,
// warnings and truncation from the mock as from the live services, and
// every recorded valuation request must get the live response back.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { status } from "@grpc/grpc-js";
import { describe, expect, test } from "vitest";
import {
  FieldProto,
  LocalTimestampProto,
  PositionFilter,
  PriceHorizonProto,
  PriceProto,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  SecurityProto,
  UUID,
  ValuationRequestProto,
  ZonedDateTime,
  decimalString,
  encodeDecimal,
  parseDecimalString,
  stampOwn,
  timestampMillis,
  type Identifier,
} from "../../shared/ledger";
import { DATA_DIR, loadStore, readLines } from "../src/store";
import {
  DEFAULT_LIMIT,
  MockError,
  NOT_RECORDED,
  priceSearch,
  runValuation,
  securitySearch,
} from "../src/services";
import { priceDigest, securityDigest } from "../src/digest";
import { summarizeValuationRequest, valuationKey } from "../src/keys";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));
const CPI = index.prices["CPI-U-NSA-CUUR0000SA0"];
const TIPS = index.prices["TIPS-91282CPU9"];

function failure(fn: () => unknown): MockError | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof MockError) return e;
    throw e;
  }
  return undefined;
}

function priceRequest(uuid: string, set?: (r: QueryPriceRequestProto) => void) {
  const r = new QueryPriceRequestProto();
  stampOwn(r);
  r.setAsOf(ZonedDateTime.now().toProto());
  const f = new PositionFilter();
  f.addObjectFilter(FieldProto.SECURITY_ID, new UUID(UUID.fromString(uuid)) as unknown as Identifier);
  r.setSearchPriceInput(f.toProto());
  set?.(r);
  return r;
}

describe("data/", () => {
  test("each price line's readable fields agree with its proto", () => {
    for (const h of Object.values(index.prices) as any[]) {
      const lines = readLines(join(DATA_DIR, h.file));
      expect(lines).toHaveLength(h.rows);
      for (const l of lines) {
        const p = PriceProto.deserializeBinary(bytes(l.proto));
        expect(new Date(timestampMillis(p.getAsOf())).toISOString()).toBe(l.asOf);
        expect(decimalString(p.getPrice())).toBe(l.price);
        expect(UUID.fromUUIDProto(p.getSecurity()!.getUuid())?.toString()).toBe(h.securityUuid);
      }
    }
  });

  test("each security line's readable fields agree with its proto", () => {
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines).toHaveLength(index.securities);
    for (const l of lines) {
      const s = SecurityProto.deserializeBinary(bytes(l.proto));
      expect(UUID.fromUUIDProto(s.getUuid())?.toString()).toBe(l.uuid);
      expect(new Date(timestampMillis(s.getAsOf())).toISOString()).toBe(l.asOf);
      expect(s.getAssetClass()).toBe(l.assetClass);
      expect(s.getProductType()).toBe(l.productType);
    }
  });

  test("each valuation line's key and summary agree with its request", () => {
    for (const l of readLines(join(DATA_DIR, "valuation.jsonl"))) {
      const request = ValuationRequestProto.deserializeBinary(bytes(l.request));
      expect(valuationKey(request)).toBe(l.key);
      const { measures, cleanPrice, assumedInflationRate, asOf } = summarizeValuationRequest(request);
      expect({ measures, cleanPrice, assumedInflationRate, asOf }).toEqual({
        measures: l.measures,
        cleanPrice: l.cleanPrice,
        assumedInflationRate: l.assumedInflationRate,
        asOf: l.asOf,
      });
    }
  });
});

describe("the page's recorded searches, replayed", () => {
  const transcript = readLines(join(DATA_DIR, "transcript.jsonl"));

  test("covers the page's seven searches", () => {
    expect(transcript.map((t) => t.rpc).sort()).toEqual([
      "Price.Search",
      "Price.Search",
      "Price.Search",
      "Price.Search",
      "Security.Search",
      "Security.Search",
      "Security.Search",
    ]);
  });

  test.each(transcript.map((t, i) => [i, t.rpc, t] as const))(
    "#%i %s: the mock answers as the live service did",
    (_i, rpc, t) => {
      if (rpc === "Security.Search") {
        const request = QuerySecurityRequestProto.deserializeBinary(bytes(t.request));
        expect(securityDigest(securitySearch(store, request))).toEqual(t.digest);
      } else {
        const request = QueryPriceRequestProto.deserializeBinary(bytes(t.request));
        expect(priceDigest(priceSearch(store, request))).toEqual(t.digest);
      }
    }
  );
});

describe("Security.Search", () => {
  test("an empty request is INVALID_ARGUMENT, as on ledger-service", () => {
    const r = new QuerySecurityRequestProto();
    expect(failure(() => securitySearch(store, r))?.code).toBe(status.INVALID_ARGUMENT);
  });

  test("a timestamp without a time zone is INVALID_ARGUMENT", () => {
    const f = new PositionFilter();
    f.addEqualsFilter(FieldProto.ASSET_CLASS, "RATES");
    const r = new QuerySecurityRequestProto().setSearchSecurityInput(f.toProto());
    const ts = ZonedDateTime.now().toProto();
    r.setAsOf(new LocalTimestampProto().setTimestamp(ts.getTimestamp()));
    expect(failure(() => securitySearch(store, r))?.code).toBe(status.INVALID_ARGUMENT);
  });

  test("an unimplemented filter is rejected, not ignored", () => {
    const f = new PositionFilter();
    f.addEqualsFilter(FieldProto.PRODUCT_TYPE, "TIPS");
    const r = new QuerySecurityRequestProto().setSearchSecurityInput(f.toProto());
    r.setAsOf(ZonedDateTime.now().toProto());
    expect(failure(() => securitySearch(store, r))?.code).toBe(status.UNIMPLEMENTED);
  });
});

describe("Price.Search", () => {
  test("no limit: the newest 1,000 with the default-limit warning, truncated", () => {
    const [r] = priceSearch(store, priceRequest(CPI.securityUuid, (q) => q.setHorizon(PriceHorizonProto.PRICE_HORIZON_MAX)));
    const rows = r.getPriceResponseList();
    expect(rows).toHaveLength(DEFAULT_LIMIT);
    expect(new Date(timestampMillis(rows[0].getAsOf())).toISOString()).toBe(CPI.last.asOf);
    expect(r.getErrorsOrWarnings()?.getWarningsList()[0].getDetail()?.getMessageForUser()).toBe(
      "Results limited to 1000 records"
    );
    expect(r.getTruncated()).toBe(true);
    expect(r.getRowCap()).toBe(DEFAULT_LIMIT);
  });

  test("limit 10,000: the TIPS's whole history, newest first, no warning", () => {
    const [r] = priceSearch(store, priceRequest(TIPS.securityUuid, (q) => q.setLimit(10_000)));
    const rows = r.getPriceResponseList();
    expect(rows).toHaveLength(TIPS.rows);
    expect(decimalString(rows[0].getPrice())).toBe(TIPS.last.price);
    expect(r.getErrorsOrWarnings()).toBeUndefined();
  });
});

describe("Valuation.RunValuation", () => {
  const lines = readLines(join(DATA_DIR, "valuation.jsonl"));

  test("records the page's three calls and the calculator grid", () => {
    const grid = index.calculatorGrid;
    expect(lines.filter((l) => l.label === "page load")).toHaveLength(3);
    // Grid requests equal to a page request are kept once, as the page's.
    expect(lines.length).toBeLessThanOrEqual(3 + grid.prices.length * 2 + grid.inflation.length);
    for (const rate of grid.inflation) {
      expect(lines.some((l) => l.assumedInflationRate === rate), rate).toBe(true);
    }
    for (const price of grid.prices) {
      expect(lines.filter((l) => l.cleanPrice === price), price).toHaveLength(2);
    }
  });

  test.each(lines.map((l) => [l.label, l.measures.join(","), l.cleanPrice, l.assumedInflationRate, l] as const))(
    "%s %s at %s, inflation %s: the live response",
    (_label, _m, _p, _r, l) => {
      const response = runValuation(store, ValuationRequestProto.deserializeBinary(bytes(l.request)));
      expect(Buffer.from(response.serializeBinary()).toString("base64")).toBe(l.response);
    }
  );

  test("an input outside the recording is UNIMPLEMENTED, saying so", () => {
    // A recorded request at a clean price that is not on the grid.
    const other = ValuationRequestProto.deserializeBinary(bytes(lines[0].request));
    other.getProductInput()!.getTips()!.setCleanPrice(encodeDecimal(parseDecimalString("99.99")));
    const e = failure(() => runValuation(store, other));
    expect(e?.code).toBe(status.UNIMPLEMENTED);
    expect(e?.message).toContain(NOT_RECORDED);
  });
});
