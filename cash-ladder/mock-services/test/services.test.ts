// The mock's two RPCs in-process (no socket), the data files against their
// protos, and the RPCs over a loopback gRPC server. (Adapted from
// risk-limits/.)
import { join } from "node:path";
import * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  PositionClient,
  PositionProto,
  QueryPositionRequestProto,
  QuerySecurityResponseProto,
  SecurityClient,
  type QueryPositionResponseProto,
  type QuerySecurityResponseProto as QSR,
} from "../../shared/ledger";
import { positionSummary, requestKey, securitySummary } from "../src/keys";
import { MockError, positionSearch, securitySearch } from "../src/services";
import { startServer } from "../src/server";
import { DATA_DIR, SECURITIES_FILE, bytes, loadStore, readIndex, readLines } from "../src/store";
import { positionRequest, securityRequest } from "../../web/src/lib/server/holdings";

const store = loadStore();
const index = readIndex();
const ASOF: string = index.asOf;
const securityLines = readLines(join(DATA_DIR, SECURITIES_FILE));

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
  test("index.json matches the files, and the request is the page's own", () => {
    expect(store.positionSearch.positions).toHaveLength(index.positionSearch.rows);
    expect(index.positionSearch.chunks.reduce((a: number, b: number) => a + b, 0)).toBe(index.positionSearch.rows);
    expect(store.securities.size).toBe(index.securitySearches);
    expect(requestKey(positionRequest(ASOF))).toBe(store.positionSearch.key);
    const req = QueryPositionRequestProto.deserializeBinary(bytes(index.positionSearch.request));
    expect(req.toObject()).toEqual(index.positionSearch.readable);
    expect(store.positionSearch.header.getErrorsOrWarnings()!.getWarningsList()).toHaveLength(
      index.positionSearch.inflationCompensationWarnings
    );
  });

  test("every positions.jsonl summary matches its proto", () => {
    for (const l of readLines(join(DATA_DIR, "positions.jsonl"))) {
      const { proto, ...summary } = l;
      expect(summary).toEqual(positionSummary(PositionProto.deserializeBinary(bytes(proto))));
    }
  });

  test("every securities line: key, summary and messages agree; one security each", () => {
    for (const l of securityLines) {
      const { key, request, responses, ...summary } = l;
      expect(requestKey({ serializeBinary: () => bytes(request) })).toBe(key);
      const decoded = responses.map((b: string) => QuerySecurityResponseProto.deserializeBinary(bytes(b)));
      expect(summary).toEqual(securitySummary(decoded));
      expect(summary.securities).toHaveLength(1);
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
    expect(mockError(() => positionSearch(store, positionRequest("2026-11-25"))).code).toBe(grpc.status.INVALID_ARGUMENT);
    const e = mockError(() => positionSearch(store, positionRequest(ASOF, "Some Other Fund")));
    expect(e.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(e.message).toMatch(/Some Other Fund/);
  });
});

describe("Security.Search", () => {
  const id: string = securityLines[0].securities[0].securityId;

  test("replays the recorded answer for a held security", () => {
    const [r] = securitySearch(store, securityRequest(id, ASOF));
    expect(r.getSecurityResponseList()).toHaveLength(1);
  });

  test("an unrecorded security or date is INVALID_ARGUMENT naming the security", () => {
    const other = "00000000-0000-0000-0000-00000000abcd";
    const e = mockError(() => securitySearch(store, securityRequest(other, ASOF)));
    expect(e.code).toBe(grpc.status.INVALID_ARGUMENT);
    expect(e.message).toContain(other);
    expect(mockError(() => securitySearch(store, securityRequest(id, "2026-11-25"))).message).toContain(id);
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

  function collect<T>(open: (c: any) => grpc.ClientReadableStream<T>, Client: any): Promise<T[]> {
    return new Promise((resolve, reject) => {
      const client = new Client(addr, grpc.credentials.createInsecure());
      const out: T[] = [];
      const s = open(client);
      s.on("data", (r: T) => out.push(r));
      s.on("end", () => (client.close(), resolve(out)));
      s.on("error", (e) => (client.close(), reject(e)));
    });
  }

  test("Position.Search streams the recorded positions, warnings on the first response", async () => {
    const responses = await collect<QueryPositionResponseProto>((c) => c.search(positionRequest(ASOF)), PositionClient);
    expect(responses.flatMap((r) => r.getPositionsList())).toHaveLength(index.positionSearch.rows);
    expect(responses[0].getErrorsOrWarnings()!.getWarningsList().length).toBe(index.positionSearch.inflationCompensationWarnings);
  });

  test("Security.Search answers; an unrecorded search ends the stream with INVALID_ARGUMENT", async () => {
    const id: string = securityLines[1].securities[0].securityId;
    const ok = await collect<QSR>((c) => c.search(securityRequest(id, ASOF)), SecurityClient);
    expect(ok[0].getSecurityResponseList()[0].getIdentifiersList()[0].getIdentifierValue()).toBe(securityLines[1].securities[0].ids);
    await expect(collect((c) => c.search(positionRequest("2026-11-25")), PositionClient)).rejects.toMatchObject({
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
