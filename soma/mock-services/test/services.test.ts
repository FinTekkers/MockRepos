// The mock's Position.Search, in-process (no socket), and one end-to-end
// read of the page's whole server load over a loopback gRPC server.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { status } from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  FieldProto,
  MeasureProto,
  PositionFilterOperator,
  PositionProto,
  PositionTypeProto,
  PositionViewProto,
  QueryPositionRequestProto,
  type QueryPositionRequestProtoT,
} from "../../shared/ledger";
import {
  DATA_DIR,
  loadStore,
  positionSummary,
  readIndex,
  readLines,
} from "../src/store";
import { CHUNK_SIZE, MockError, positionSearch } from "../src/services";
import { startServer } from "../src/server";
import {
  SOMA_FIELDS,
  SOMA_HISTORY_FIELDS,
  SOMA_HISTORY_MEASURES,
  SOMA_MIX_FIELDS,
  SOMA_MIX_MEASURES,
  SOMA_POSITION_FIELDS,
  SOMA_PROBE_FIELDS,
  somaRequest,
} from "../../web/src/lib/server/free-soma";

const store = loadStore();
const index = readIndex();
const WEEK: string = index.week;
const PRIOR: string = index.priorWeek;

/** The page's request for `name`, built fresh with its own builder. */
function pageRequest(name: string, week = WEEK): QueryPositionRequestProtoT {
  switch (name) {
    case "week":
      return somaRequest(week, SOMA_POSITION_FIELDS).toProto();
    case "prior":
      return somaRequest(PRIOR, SOMA_FIELDS).toProto();
    case "history":
      return somaRequest(week, SOMA_HISTORY_FIELDS, SOMA_HISTORY_MEASURES).toProto();
    case "mix":
      return somaRequest(week, SOMA_MIX_FIELDS, SOMA_MIX_MEASURES).toProto();
    case "probe":
      return somaRequest(week, SOMA_PROBE_FIELDS, SOMA_HISTORY_MEASURES).toProto();
  }
  throw new Error(name);
}

function rejects(request: QueryPositionRequestProtoT): MockError {
  try {
    positionSearch(store, request);
  } catch (e) {
    if (e instanceof MockError) return e;
    throw e;
  }
  throw new Error("expected a MockError");
}

const clone = (r: QueryPositionRequestProtoT) =>
  QueryPositionRequestProto.deserializeBinary(r.serializeBinary());

describe("data/", () => {
  test("each line's readable summary agrees with its proto", () => {
    const files = readdirSync(join(DATA_DIR, "positions"));
    expect(files.sort()).toEqual([
      "history.jsonl",
      "mix.jsonl.gz",
      "prior.jsonl",
      "probe.jsonl",
      "week.jsonl",
    ]);
    let n = 0;
    for (const file of files) {
      for (const { proto, ...summary } of readLines(join(DATA_DIR, "positions", file))) {
        const p = PositionProto.deserializeBinary(new Uint8Array(Buffer.from(proto, "base64")));
        expect(summary).toEqual(positionSummary(p));
        n++;
      }
    }
    expect(n).toBe(
      Object.values(index.searches as Record<string, { rows: number }>).reduce(
        (s, x) => s + x.rows,
        0
      )
    );
  });

  test("index.json's requests are the page's own, byte for byte", () => {
    for (const s of store.searches) {
      expect(Buffer.from(s.request.serializeBinary())).toEqual(
        Buffer.from(pageRequest(s.name).serializeBinary())
      );
    }
  });
});

describe("Position.Search", () => {
  test.each(["week", "prior", "history", "mix", "probe"])(
    "%s: the recorded positions, in order, in responses of at most 1,000, each echoing the request",
    (name) => {
      const request = pageRequest(name);
      const recorded = store.searches.find((s) => s.name === name)!;
      const responses = positionSearch(store, request);
      expect(responses.map((r) => r.getPositionsList().length)).toEqual(recorded.chunks);
      expect(Math.max(...recorded.chunks)).toBeLessThanOrEqual(CHUNK_SIZE);
      const positions = responses.flatMap((r) => r.getPositionsList());
      expect(positions).toHaveLength(index.searches[name].rows);
      const bytes = (ps: { serializeBinary(): Uint8Array }[]) =>
        Buffer.concat(ps.map((p) => p.serializeBinary()));
      expect(bytes(positions).equals(bytes(recorded.positions))).toBe(true);
      for (const r of responses) {
        expect(Buffer.from(r.getPositionRequest()!.serializeBinary())).toEqual(
          Buffer.from(request.serializeBinary())
        );
      }
    }
  );

  test("the warnings ride on the first response only, as on ledger-service", () => {
    const responses = positionSearch(store, pageRequest("week"));
    expect(responses[0].getErrorsOrWarnings()?.getWarningsList().length).toBe(
      index.searches.week.firstResponseWarnings
    );
    const mix = positionSearch(store, pageRequest("mix"));
    expect(mix.length).toBeGreaterThan(1);
    for (const r of mix.slice(1)) expect(r.hasErrorsOrWarnings()).toBe(false);
  });

  test("the order of fields and measures does not matter; no measures means DIRECTED_QUANTITY", () => {
    const request = pageRequest("history");
    request.setFieldsList([...request.getFieldsList()].reverse());
    request.setMeasuresList([]);
    expect(positionSearch(store, request).flatMap((r) => r.getPositionsList())).toHaveLength(
      index.searches.history.rows
    );
  });

  test("UNKNOWN position type and view read as TRANSACTION and DEFAULT_VIEW", () => {
    const request = pageRequest("probe");
    expect(request.getPositionType()).toBe(PositionTypeProto.TRANSACTION);
    request.setPositionType(PositionTypeProto.UNKNOWN_POSITION_TYPE);
    request.setPositionView(PositionViewProto.UNKNOWN_POSITION_VIEW);
    expect(positionSearch(store, request).length).toBeGreaterThan(0);
    request.setPositionType(PositionTypeProto.TAX_LOT);
    expect(rejects(request).code).toBe(status.INVALID_ARGUMENT);
  });

  test("a week that was not recorded is INVALID_ARGUMENT, naming what is", () => {
    const e = rejects(pageRequest("week", "2026-11-25"));
    expect(e.code).toBe(status.INVALID_ARGUMENT);
    expect(e.message).toMatch(/Not recorded/);
    expect(e.message).toContain(`week ${WEEK}`);
  });

  test("another grouping or measure is INVALID_ARGUMENT, never an answer to a different search", () => {
    const fields = pageRequest("week");
    fields.setFieldsList([FieldProto.IDENTIFIER]);
    expect(rejects(fields).code).toBe(status.INVALID_ARGUMENT);
    const measures = pageRequest("prior");
    measures.setMeasuresList([MeasureProto.DIRECTED_QUANTITY]);
    expect(rejects(measures).code).toBe(status.INVALID_ARGUMENT);
  });

  test("another portfolio is INVALID_ARGUMENT", () => {
    const request = clone(pageRequest("week"));
    request.getFilterFields()!.getFiltersList()[0].setStringValue("Some Other Portfolio");
    expect(rejects(request).code).toBe(status.INVALID_ARGUMENT);
  });

  test("a filter the mock does not implement is rejected, never ignored", () => {
    const extra = clone(pageRequest("week"));
    const filters = extra.getFilterFields()!;
    const copy = filters.getFiltersList()[1].cloneMessage();
    copy.setOperator(PositionFilterOperator.MORE_THAN_OR_EQUALS);
    filters.addFilters(copy);
    expect(rejects(extra).message).toMatch(/Invalid filter/);

    const missing = clone(pageRequest("week"));
    missing.getFilterFields()!.setFiltersList([missing.getFilterFields()!.getFiltersList()[0]]);
    expect(rejects(missing).code).toBe(status.INVALID_ARGUMENT);
  });

  test("an as_of with no time_zone is INVALID_ARGUMENT, as on the live services", () => {
    const request = pageRequest("week");
    request.getAsOf()!.setTimeZone("");
    expect(rejects(request).message).toMatch(/time_zone is required/);
    const none = pageRequest("week");
    none.clearAsOf();
    expect(rejects(none).code).toBe(status.INVALID_ARGUMENT);
  });
});

describe("the page's load over gRPC (loopback)", () => {
  let stop: () => void;
  let free: typeof import("../../web/src/lib/server/free-soma");

  beforeAll(async () => {
    const { server, port } = await startServer("127.0.0.1:0", store);
    stop = () => server.forceShutdown();
    process.env.MOCK_GRPC_ADDR = `127.0.0.1:${port}`;
    vi.resetModules();
    free = await import("../../web/src/lib/server/free-soma");
  });

  afterAll(() => stop?.());

  test("every section loads for the recorded week, including the streamed two", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const data = await free.loadFreeSoma(null, new Date(index.recordedAt));
    expect(data.asOf).toBe(WEEK);
    if (!data.snapshot.ok || !data.positions.ok || !data.maturity.ok) {
      throw new Error("a section is unavailable");
    }
    expect(data.positions.data.rows.length).toBeGreaterThan(300);
    const history = await data.streamed.history;
    if (!history.ok) throw new Error(history.message);
    expect(history.data.points.at(-1)?.week).toBe(WEEK);
    const mix = await data.streamed.mix!;
    if (!mix.ok) throw new Error(mix.message);
    expect(mix.data.latest.week).toBe(WEEK);
  }, 120_000);

  test("a week the mock did not record makes the week's sections unavailable, never another week's figures", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const data = await free.fetchFreeSoma("2026-10-07", new Date(index.recordedAt));
    expect(data.snapshot).toEqual({
      ok: false,
      message: "Unavailable for Oct 7, 2026: the live SOMA holdings could not be loaded.",
    });
  }, 30_000);
});
