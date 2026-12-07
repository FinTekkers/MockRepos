// The mock's four RPCs in-process (no socket), the data files against their
// protos, and the RPCs over a loopback gRPC server.
import { join } from "node:path";
import * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  PositionClient,
  PositionProto,
  QueryPriceResponseProto,
  QuerySecurityResponseProto,
  ValuationRequestProto,
  ValuationResponseProto,
  type QueryPositionResponseProto,
} from "../../shared/ledger";
import {
  positionSummary,
  priceSummary,
  requestKey,
  securitySummary,
  valuationRequestSummary,
  valuationResponseSummary,
} from "../src/keys";
import { MockError, NOT_RECORDED, positionSearch, priceSearch, runValuation, securitySearch } from "../src/services";
import { startServer } from "../src/server";
import { DATA_DIR, bytes, loadStore, readIndex, readLines } from "../src/store";
import { positionRequest, priceRequest, securityRequest, valuationRequest } from "../../web/src/lib/server/book";

const store = loadStore();
const index = readIndex();
const ASOF: string = index.asOf;

function mockError(fn: () => unknown): MockError {
  try {
    fn();
  } catch (e) {
    if (e instanceof MockError) return e;
    throw e;
  }
  throw new Error("expected a MockError");
}

describe("data/", () => {
  test("index.json matches the files", () => {
    expect(store.positionSearch.positions).toHaveLength(index.positionSearch.rows);
    expect(index.positionSearch.chunks.reduce((a: number, b: number) => a + b, 0)).toBe(index.positionSearch.rows);
    expect(store.securities.size).toBe(index.securitySearches);
    expect(store.prices.size).toBe(index.priceSearches);
    expect(store.valuations.size).toBe(index.valuations);
    expect(index.book).toBe(index.selection.topN);
  });

  test("every positions.jsonl summary matches its proto", () => {
    for (const l of readLines(join(DATA_DIR, "positions.jsonl"))) {
      const { proto, ...summary } = l;
      expect(summary).toEqual(positionSummary(PositionProto.deserializeBinary(bytes(proto))));
    }
  });

  test("every securities / prices / valuation line: key, summary and messages agree", () => {
    for (const l of readLines(join(DATA_DIR, "securities.jsonl"))) {
      const { key, request, responses, ...summary } = l;
      expect(requestKey({ serializeBinary: () => bytes(request) })).toBe(key);
      expect(summary).toEqual(
        securitySummary(responses.map((b: string) => QuerySecurityResponseProto.deserializeBinary(bytes(b))))
      );
    }
    for (const l of readLines(join(DATA_DIR, "prices.jsonl"))) {
      const { key, request, responses, ...summary } = l;
      expect(requestKey({ serializeBinary: () => bytes(request) })).toBe(key);
      expect(summary).toEqual(
        priceSummary(responses.map((b: string) => QueryPriceResponseProto.deserializeBinary(bytes(b))))
      );
    }
    for (const l of readLines(join(DATA_DIR, "valuation.jsonl"))) {
      const { key, request, response, ...summary } = l;
      const req = ValuationRequestProto.deserializeBinary(bytes(request));
      expect(requestKey(req)).toBe(key);
      expect(summary).toEqual({
        ...valuationRequestSummary(req),
        ...valuationResponseSummary(ValuationResponseProto.deserializeBinary(bytes(response))),
      });
    }
  });
});

describe("Position.Search", () => {
  test("replays the recorded search for the page's request, echoing it", () => {
    const request = positionRequest(ASOF);
    const responses = positionSearch(store, request);
    expect(responses.map((r) => r.getPositionsList().length)).toEqual(index.positionSearch.chunks);
    expect(responses.flatMap((r) => r.getPositionsList())).toEqual(store.positionSearch.positions);
    for (const r of responses) expect(r.getPositionRequest()!.serializeBinary()).toEqual(request.serializeBinary());
  });

  test("another date or portfolio is INVALID_ARGUMENT", () => {
    expect(mockError(() => positionSearch(store, positionRequest("2026-11-25"))).code).toBe(
      grpc.status.INVALID_ARGUMENT
    );
    const e = mockError(() => positionSearch(store, positionRequest(ASOF, "Some Other Fund")));
    expect(e.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(e.message).toMatch(/Some Other Fund/);
  });
});

describe("Security.Search and Price.Search", () => {
  const first = store.positionSearch.positions
    .map((p) => positionSummary(p))
    .find((s) => readLines(join(DATA_DIR, "securities.jsonl")).some((l) => l.securities[0].securityId === s.securityId))!;

  test("replay the recorded answer for a book security", () => {
    const [sec] = securitySearch(store, securityRequest(first.securityId, ASOF));
    expect(sec.getSecurityResponseList()).toHaveLength(1);
    const [price] = priceSearch(store, priceRequest(first.securityId, ASOF));
    expect(price.getPriceResponseList()).toHaveLength(1);
  });

  test("an unrecorded security or date is INVALID_ARGUMENT naming it", () => {
    const other = "00000000-0000-0000-0000-00000000abcd";
    const e = mockError(() => securitySearch(store, securityRequest(other, ASOF)));
    expect(e.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(e.message).toContain(other);
    const p = mockError(() => priceSearch(store, priceRequest(first.securityId, "2026-11-25")));
    expect(p.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(p.message).toContain(first.securityId);
  });
});

describe("Valuation.RunValuation", () => {
  const line = readLines(join(DATA_DIR, "valuation.jsonl"))[0];
  const recorded = ValuationRequestProto.deserializeBinary(bytes(line.request));
  const security = recorded.getProductInput()!.getBond()!.getSecurity()!;

  test("replays the recorded response for the page's own request", () => {
    const request = valuationRequest(security, line.cleanPrice, line.directedQuantity, ASOF);
    expect(requestKey(request)).toBe(line.key);
    const response = runValuation(store, request);
    expect(valuationResponseSummary(response)).toEqual({ measureResults: line.measureResults });
  });

  test("another quantity or price is UNIMPLEMENTED: not in the recording", () => {
    const e = mockError(() => runValuation(store, valuationRequest(security, line.cleanPrice, "1000000", ASOF)));
    expect(e.code).toBe(grpc.status.UNIMPLEMENTED);
    expect(e.message).toContain(NOT_RECORDED);
    expect(e.message).toContain("quantity 1000000");
  });
});

describe("over loopback gRPC", () => {
  let server: grpc.Server;
  let addr: string;
  beforeAll(async () => {
    const started = await startServer("127.0.0.1:0", store);
    server = started.server;
    addr = `127.0.0.1:${started.port}`;
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterAll(() => {
    server?.forceShutdown();
    vi.restoreAllMocks();
  });

  const search = (request: ReturnType<typeof positionRequest>) =>
    new Promise<QueryPositionResponseProto[]>((resolve, reject) => {
      const client = new PositionClient(addr, grpc.credentials.createInsecure());
      const out: QueryPositionResponseProto[] = [];
      const s = client.search(request);
      s.on("data", (r: QueryPositionResponseProto) => out.push(r));
      s.on("end", () => (client.close(), resolve(out)));
      s.on("error", (e) => (client.close(), reject(e)));
    });

  test("Position.Search streams the recorded positions", async () => {
    const responses = await search(positionRequest(ASOF));
    expect(responses.flatMap((r) => r.getPositionsList())).toHaveLength(index.positionSearch.rows);
  });

  test("an unrecorded search ends the stream with INVALID_ARGUMENT", async () => {
    await expect(search(positionRequest("2026-11-25"))).rejects.toMatchObject({
      code: grpc.status.INVALID_ARGUMENT,
    });
  });

  test("an RPC the mock does not implement is UNIMPLEMENTED", async () => {
    const client = new PositionClient(addr, grpc.credentials.createInsecure());
    const err = await new Promise<grpc.ServiceError | null>((resolve) =>
      client.validateQueryRequest(positionRequest(ASOF), (e: grpc.ServiceError | null) => resolve(e))
    );
    client.close();
    expect(err?.code).toBe(grpc.status.UNIMPLEMENTED);
  });
});
