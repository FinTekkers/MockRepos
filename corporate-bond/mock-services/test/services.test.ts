// The mock services in-process (no socket): data/ summaries agree with the
// protos, Security.Search follows ledger-service's rules the page relies on,
// and Valuation.RunValuation replays the recording and refuses anything
// else with "input not in the mock recording".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { status } from "@grpc/grpc-js";
import { describe, expect, test } from "vitest";
import {
  FieldProto,
  Identifier,
  IdentifierProto,
  IdentifierTypeProto,
  LocalDateProto,
  PositionFilter,
  PositionFilterOperator,
  QuerySecurityRequestProto,
  SecurityProto,
  UUID,
  ValuationRequestProto,
  ValuationResponseProto,
  ZonedDateTime,
  decimalString,
  encodeDecimal,
  parseDecimalString,
  stampOwn,
  timestampMillis,
} from "../../shared/ledger";
import { measureName, summarizeValuationRequest, valuationKey } from "../src/keys";
import { MockError, NOT_RECORDED, runValuation, securitySearch } from "../src/services";
import { DATA_DIR, bytes, loadStore, readLines } from "../src/store";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const securityLines = readLines(join(DATA_DIR, "securities.jsonl"));
const valuationLines = readLines(join(DATA_DIR, "valuation.jsonl"));
const ISIN = "USU2069EAA83";

function errorOf(fn: () => unknown): MockError {
  try {
    fn();
  } catch (e) {
    if (e instanceof MockError) return e;
    throw e;
  }
  throw new Error("expected a MockError");
}

function isinRequest(isin = ISIN, asOf = ZonedDateTime.now().toProto()) {
  const filter = new PositionFilter();
  filter.addObjectFilter(
    FieldProto.IDENTIFIER,
    new Identifier(
      new IdentifierProto().setIdentifierType(IdentifierTypeProto.ISIN).setIdentifierValue(isin)
    )
  );
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(asOf);
  request.setSearchSecurityInput(filter.toProto());
  return request;
}

const recordedRequest = (line: Record<string, any>) =>
  ValuationRequestProto.deserializeBinary(bytes(line.request));

describe("data/", () => {
  test("index.json matches the files", () => {
    expect(securityLines).toHaveLength(index.securities);
    expect(valuationLines).toHaveLength(index.valuations);
    expect(valuationLines.filter((l) => l.label === "page load")).toHaveLength(index.pageValuations);
    expect(index.calculatorGrid).toMatchObject({ from: "60", to: "110", step: "0.125", prices: 401 });
  });

  test("each security line's summary matches its proto", () => {
    for (const line of securityLines) {
      const s = SecurityProto.deserializeBinary(bytes(line.proto));
      expect(line.uuid).toBe(UUID.fromUUIDProto(s.getUuid())?.toString());
      expect(line.asOf).toBe(new Date(timestampMillis(s.getAsOf())).toISOString());
      expect(line.assetClass).toBe(s.getAssetClass());
      expect(line.productType).toBe(s.getProductType());
      expect(line.issuer).toBe(s.getIssuerName());
      expect(line.ids).toBe(
        s.getIdentifiersList().map((i) => `${i.getIdentifierType()}:${i.getIdentifierValue()}`).join(" ")
      );
    }
  });

  test("each valuation line's summary, key and results match its protos", () => {
    for (const line of valuationLines) {
      const request = recordedRequest(line);
      const response = ValuationResponseProto.deserializeBinary(bytes(line.response));
      expect(line.key).toBe(valuationKey(request));
      expect(line).toMatchObject(summarizeValuationRequest(request));
      expect(line.measureResults).toEqual(
        Object.fromEntries(
          response
            .getMeasureResultsList()
            .map((e) => [measureName(e.getMeasure()), decimalString(e.getMeasureDecimalValue())])
        )
      );
      expect(line.cashflows).toBe(response.getCashflowsList().length);
      expect(line.tradeDate).toBe(index.tradeDate);
      expect(line.settlementDate).toBe(index.settlementDate);
    }
  });

  test("the grid: every price from 60 to 110 in 0.125 steps has a main and a DV01 recording", () => {
    const byPrice = new Map<string, Set<string | null>>();
    for (const l of valuationLines) {
      if (l.measures.length === 1 && l.measures[0] === "YIELD_TO_MATURITY") continue; // sweep
      const set = byPrice.get(l.cleanPrice) ?? new Set();
      set.add(l.directedQuantity);
      byPrice.set(l.cleanPrice, set);
    }
    expect(byPrice.size).toBe(401);
    for (let i = 0; i <= 400; i++) {
      const p = String(60 + i * 0.125);
      expect([...(byPrice.get(p) ?? [])].sort(), p).toEqual(["100", "1000000"]);
    }
  });
});

describe("Security.Search", () => {
  test("the ISIN finds the CoreWeave notes, in one response", () => {
    const responses = securitySearch(store, isinRequest());
    expect(responses).toHaveLength(1);
    const found = responses[0].getSecurityResponseList();
    expect(found).toHaveLength(1);
    expect(found[0].getIssuerName()).toBe("CoreWeave, Inc.");
    expect(decimalString(found[0].getBondDetails()?.getCouponRate())).toBe("9.25");
  });

  test("another ISIN finds nothing", () => {
    expect(securitySearch(store, isinRequest("US0000000000"))[0].getSecurityResponseList()).toEqual([]);
  });

  test("as of before the security existed finds nothing", () => {
    const before = ZonedDateTime.from(new Date("2025-01-01T00:00:00Z")).toProto();
    expect(securitySearch(store, isinRequest(ISIN, before))[0].getSecurityResponseList()).toEqual([]);
  });

  test("an empty request is INVALID_ARGUMENT", () => {
    const request = new QuerySecurityRequestProto();
    expect(errorOf(() => securitySearch(store, request)).code).toBe(status.INVALID_ARGUMENT);
  });

  test("a LocalTimestampProto without time_zone is INVALID_ARGUMENT", () => {
    const asOf = ZonedDateTime.now().toProto();
    asOf.setTimeZone("");
    expect(errorOf(() => securitySearch(store, isinRequest(ISIN, asOf))).code).toBe(status.INVALID_ARGUMENT);
  });

  test("an unsupported filter is rejected, not ignored", () => {
    const request = isinRequest();
    request.getSearchSecurityInput()!.getFiltersList()[0].setOperator(PositionFilterOperator.NOT_EQUALS);
    expect(errorOf(() => securitySearch(store, request)).code).toBe(status.UNIMPLEMENTED);
  });
});

describe("Valuation.RunValuation: replay", () => {
  test("every recorded request gets its live response, byte for byte", () => {
    for (const line of valuationLines) {
      const response = runValuation(store, recordedRequest(line));
      expect(Buffer.from(response.serializeBinary()).toString("base64")).toBe(line.response);
    }
  });

  test("asof_datetime (the clock) does not matter: the settlement convention decides", () => {
    const request = recordedRequest(valuationLines[0]);
    request.setAsofDatetime(ZonedDateTime.from(new Date("2030-01-01T00:00:00Z")).toProto());
    expect(Buffer.from(runValuation(store, request).serializeBinary()).toString("base64")).toBe(
      valuationLines[0].response
    );
  });

  test("85.000 finds the recording for 85", () => {
    const line = valuationLines.find((l) => l.cleanPrice === "85" && l.directedQuantity === "100" && l.measures.length > 1)!;
    const request = recordedRequest(line);
    request.getProductInput()!.getBond()!.setCleanPrice(encodeDecimal(parseDecimalString("85.000")));
    expect(Buffer.from(runValuation(store, request).serializeBinary()).toString("base64")).toBe(line.response);
  });

  test("an off-grid price is UNIMPLEMENTED: input not in the mock recording", () => {
    const request = recordedRequest(valuationLines[0]);
    request.getProductInput()!.getBond()!.setCleanPrice(encodeDecimal(parseDecimalString("81.3")));
    const e = errorOf(() => runValuation(store, request));
    expect(e.code).toBe(status.UNIMPLEMENTED);
    expect(e.message).toContain(NOT_RECORDED);
    expect(e.message).toContain("clean price 81.3");
    expect(e.message).toContain(`clean prices 60 to 110 in steps of 0.125 at trade date ${index.tradeDate}`);
  });

  test("another trade date is not in the recording", () => {
    const request = recordedRequest(valuationLines[0]);
    request.getSettlementConvention()!.setTradeDate(new LocalDateProto().setYear(2026).setMonth(11).setDay(25));
    const e = errorOf(() => runValuation(store, request));
    expect(e.code).toBe(status.UNIMPLEMENTED);
    expect(e.message).toContain("trade date 2026-11-25");
  });

  test("another face is not in the recording", () => {
    const request = recordedRequest(valuationLines[0]);
    request.getPositionInput()!.getMeasuresList()[0].setMeasureDecimalValue(encodeDecimal(parseDecimalString("5000")));
    expect(errorOf(() => runValuation(store, request)).message).toContain(NOT_RECORDED);
  });

});
