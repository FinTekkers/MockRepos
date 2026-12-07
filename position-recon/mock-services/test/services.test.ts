// The mock's Position.Search, in-process (no socket): the two portfolios,
// each recorded as-of date, the rejections; and one end-to-end read of the
// page's whole server load over a loopback gRPC server.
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
import { DATA_DIR, loadStore, positionSummary, readIndex, readLines } from "../src/store";
import { CHUNK_SIZE, MockError, positionSearch } from "../src/services";
import { startServer } from "../src/server";
import { readConfig, reconRequest, rowOf } from "../../web/src/lib/server/recon-load";

const store = loadStore();
const index = readIndex();
const config = readConfig();
const [TRADER, CUSTODIAN] = ["trader", "custodian"].map(
  (role) => config.portfolios.find((p) => p.role === role)!
);

/** The app's request for `role` on `asOf`, built fresh with its own builder. */
function appRequest(role: "trader" | "custodian", asOf: string): QueryPositionRequestProtoT {
  return reconRequest(role === "trader" ? TRADER : CUSTODIAN, asOf, config.maturityOnOrBefore).toProto();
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

const NAMES = config.asOfs.flatMap((d) => [`trader ${d}`, `custodian ${d}`]);

describe("data/", () => {
  test("one recorded search per portfolio and as-of date", () => {
    expect(Object.keys(index.searches).sort()).toEqual([...NAMES].sort());
    expect(readdirSync(join(DATA_DIR, "positions")).sort()).toEqual(
      config.asOfs.flatMap((d) => [`custodian-${d}.jsonl`, `trader-${d}.jsonl`]).sort()
    );
  });

  test("each line's readable summary agrees with its proto", () => {
    let n = 0;
    for (const s of Object.values(index.searches as Record<string, { file: string }>)) {
      for (const { proto, ...summary } of readLines(join(DATA_DIR, s.file))) {
        const p = PositionProto.deserializeBinary(new Uint8Array(Buffer.from(proto, "base64")));
        expect(summary).toEqual(positionSummary(p));
        n++;
      }
    }
    expect(n).toBe(
      Object.values(index.searches as Record<string, { rows: number }>).reduce((s, x) => s + x.rows, 0)
    );
  });

  test("index.json's requests are the app's own, byte for byte", () => {
    for (const s of store.searches) {
      const [role, asOf] = s.name.split(" ") as ["trader" | "custodian", string];
      expect(Buffer.from(s.request.serializeBinary())).toEqual(
        Buffer.from(appRequest(role, asOf).serializeBinary())
      );
    }
  });

  test("modest size: 30-80 positions per side", () => {
    for (const s of store.searches) {
      expect(s.positions.length).toBeGreaterThanOrEqual(30);
      expect(s.positions.length).toBeLessThanOrEqual(80);
    }
  });
});

describe("Position.Search", () => {
  test.each(NAMES)("%s: the recorded positions, in order, each response echoing the request", (name) => {
    const [role, asOf] = name.split(" ") as ["trader" | "custodian", string];
    const request = appRequest(role, asOf);
    const recorded = store.searches.find((s) => s.name === name)!;
    const responses = positionSearch(store, request);
    expect(responses.map((r) => r.getPositionsList().length)).toEqual(recorded.chunks);
    expect(Math.max(...recorded.chunks)).toBeLessThanOrEqual(CHUNK_SIZE);
    const positions = responses.flatMap((r) => r.getPositionsList());
    const bytes = (ps: { serializeBinary(): Uint8Array }[]) =>
      Buffer.concat(ps.map((p) => p.serializeBinary()));
    expect(bytes(positions).equals(bytes(recorded.positions))).toBe(true);
    for (const r of responses) {
      expect(Buffer.from(r.getPositionRequest()!.serializeBinary())).toEqual(
        Buffer.from(request.serializeBinary())
      );
    }
  });

  test("the portfolio in the request picks the view: the two answers differ", () => {
    const asOf = config.asOfs[0];
    const keys = (role: "trader" | "custodian") =>
      positionSearch(store, appRequest(role, asOf))
        .flatMap((r) => r.getPositionsList())
        .map((p) => rowOf(p).identifierValue);
    const trader = keys("trader");
    const custodian = keys("custodian");
    expect(trader).not.toEqual(custodian);
    // Mostly the same securities: it is the same book, two views.
    const common = trader.filter((k) => custodian.includes(k));
    expect(common.length).toBeGreaterThan(trader.length - 5);
  });

  test("the warnings ride on the first response only", () => {
    const [first] = positionSearch(store, appRequest("trader", config.asOfs[0]));
    expect(first.getErrorsOrWarnings()?.getWarningsList().length).toBe(
      index.searches[`trader ${config.asOfs[0]}`].firstResponseWarnings
    );
  });

  test("the order of fields and measures does not matter", () => {
    const request = appRequest("custodian", config.asOfs[1]);
    request.setFieldsList([...request.getFieldsList()].reverse());
    request.setMeasuresList([...request.getMeasuresList()].reverse());
    expect(positionSearch(store, request).flatMap((r) => r.getPositionsList())).toHaveLength(
      index.searches[`custodian ${config.asOfs[1]}`].rows
    );
  });

  test("UNKNOWN position type and view read as TRANSACTION and DEFAULT_VIEW; TAX_LOT is not recorded", () => {
    const request = appRequest("trader", config.asOfs[0]);
    request.setPositionType(PositionTypeProto.UNKNOWN_POSITION_TYPE);
    request.setPositionView(PositionViewProto.UNKNOWN_POSITION_VIEW);
    expect(positionSearch(store, request).length).toBeGreaterThan(0);
    request.setPositionType(PositionTypeProto.TAX_LOT);
    expect(rejects(request).code).toBe(status.INVALID_ARGUMENT);
  });

  test("a date that was not recorded is INVALID_ARGUMENT, naming what is", () => {
    const e = rejects(appRequest("trader", "2026-11-20"));
    expect(e.code).toBe(status.INVALID_ARGUMENT);
    expect(e.message).toMatch(/Not recorded/);
    expect(e.message).toContain(`trader ${config.asOfs[0]}`);
  });

  test("another portfolio, or the right one on the wrong basis, is INVALID_ARGUMENT", () => {
    const other = clone(appRequest("trader", config.asOfs[0]));
    other.getFilterFields()!.getFiltersList()[0].setStringValue("Some Other Portfolio");
    expect(rejects(other).code).toBe(status.INVALID_ARGUMENT);
    // The custodian's name cut on trade date was never recorded.
    const basis = reconRequest(
      { name: CUSTODIAN.name, basis: "TRADE_DATE" },
      config.asOfs[0],
      config.maturityOnOrBefore
    ).toProto();
    expect(rejects(basis).message).toMatch(/Not recorded/);
  });

  test("another grouping or measure is INVALID_ARGUMENT, never an answer to a different search", () => {
    const fields = appRequest("trader", config.asOfs[0]);
    fields.setFieldsList([FieldProto.IDENTIFIER]);
    expect(rejects(fields).code).toBe(status.INVALID_ARGUMENT);
    const measures = appRequest("trader", config.asOfs[0]);
    measures.setMeasuresList([MeasureProto.DIRECTED_QUANTITY]);
    expect(rejects(measures).code).toBe(status.INVALID_ARGUMENT);
  });

  test("a filter the mock does not implement is rejected, never ignored", () => {
    const extra = clone(appRequest("trader", config.asOfs[0]));
    const filters = extra.getFilterFields()!;
    const copy = filters.getFiltersList()[1].cloneMessage();
    copy.setOperator(PositionFilterOperator.MORE_THAN_OR_EQUALS);
    filters.addFilters(copy);
    expect(rejects(extra).message).toMatch(/Invalid filter/);

    const missing = clone(appRequest("trader", config.asOfs[0]));
    missing.getFilterFields()!.setFiltersList([missing.getFilterFields()!.getFiltersList()[0]]);
    expect(rejects(missing).code).toBe(status.INVALID_ARGUMENT);
  });

  test("an as_of with no time_zone is INVALID_ARGUMENT, as on the live services", () => {
    const request = appRequest("trader", config.asOfs[0]);
    request.getAsOf()!.setTimeZone("");
    expect(rejects(request).message).toMatch(/time_zone is required/);
    const none = appRequest("trader", config.asOfs[0]);
    none.clearAsOf();
    expect(rejects(none).code).toBe(status.INVALID_ARGUMENT);
  });
});

describe("the page's load over gRPC (loopback)", () => {
  let stop: () => void;
  let load: typeof import("../../web/src/lib/server/recon-load");

  beforeAll(async () => {
    const { server, port } = await startServer("127.0.0.1:0", store);
    stop = () => server.forceShutdown();
    process.env.MOCK_GRPC_ADDR = `127.0.0.1:${port}`;
    vi.resetModules();
    load = await import("../../web/src/lib/server/recon-load");
  });

  afterAll(() => stop?.());

  test("both searches load and reconcile for each recorded date", async () => {
    for (const asOf of config.asOfs) {
      const page = await load.loadRecon(new URLSearchParams({ asOf }));
      if (!page.recon.ok) throw new Error(page.recon.message);
      const s = page.recon.data.summary;
      expect(s.traderPositions).toBe(index.searches[`trader ${asOf}`].rows);
      expect(s.custodianPositions).toBe(index.searches[`custodian ${asOf}`].rows);
      expect(s.counts.MATCHED).toBeGreaterThan(50);
    }
  }, 30_000);

  test("a date the mock did not record is unavailable, never another date's figures", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const page = await load.loadRecon(new URLSearchParams({ asOf: "2026-10-07" }));
    expect(page.recon).toEqual({
      ok: false,
      message: "Unavailable for 2026-10-07: the positions could not be loaded.",
    });
  }, 30_000);
});
