// The page's server load end to end over loopback gRPC: a mock server on an
// ephemeral 127.0.0.1 port (the one network path the project allows), and
// ui-service's fetchFreeCorporateBond (web/src/lib/server/free-corporate-bond.ts)
// reading from it. The default load must equal data/load.json, the same
// load run against the live services when the data was recorded. Then the
// calculator over the same wire: a grid price fills every section; any
// other input gets "input not in the mock recording", which the page shows
// as unavailable.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  SecurityServiceDef,
  ValuationClient,
  ValuationRequestProto,
  ValuationServiceDef,
} from "../../shared/ledger";
import { startServer } from "../src/server";
import { DATA_DIR, loadStore } from "../src/store";
import { NOT_RECORDED } from "../src/services";

const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const liveLoad = JSON.parse(readFileSync(join(DATA_DIR, "load.json"), "utf8"));
const NOW = new Date(index.now);
const NO_KEY = "mockrepos-no-key";
let server: grpc.Server;
let addr: string;
let bond: typeof import("$lib/server/free-corporate-bond");

beforeAll(async () => {
  const started = await startServer("127.0.0.1:0", loadStore());
  server = started.server;
  addr = `127.0.0.1:${started.port}`;
  // Read by $lib/grpc-auth on import.
  process.env.MOCK_GRPC_ADDR = addr;
  bond = await import("$lib/server/free-corporate-bond");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  server?.forceShutdown();
  vi.restoreAllMocks();
});

describe("/free/corporate-bond/crwv-2030 over the mock", () => {
  test("the default load equals the live load recorded with the data", async () => {
    const data = await bond.fetchFreeCorporateBond(NO_KEY, new URLSearchParams(), NOW);
    expect(data).toEqual(liveLoad);
  }, 60_000);

  test.each(["60", "75.125", "99.875", "100", "110"])(
    "grid price %s fills the calculator and the sweep",
    async (price) => {
      const data = await bond.fetchFreeCorporateBond(NO_KEY, new URLSearchParams({ price }), NOW);
      expect(data.fieldErrors).toEqual({});
      expect(data.input.tradeDate).toBe(index.tradeDate);
      if (data.calc.status !== "ok") throw new Error(data.calc.status);
      expect(data.calc.data.settlementDate).toBe(index.settlementDate);
      expect(data.calc.data.ytm).not.toBeNull();
      expect(data.calc.data.dv01).not.toBeNull();
      expect(data.calc.data.cashflows.length).toBeGreaterThan(0);
      if (data.sweep.status !== "ok") throw new Error(data.sweep.status);
      expect(data.sweep.points.filter((p) => p.marked).map((p) => p.price)).toEqual([price]);
    },
    60_000
  );

  test("an off-grid price: the calculator is unavailable, as when valuation-service fails", async () => {
    const data = await bond.fetchFreeCorporateBond(NO_KEY, new URLSearchParams({ price: "81.3" }), NOW);
    expect(data.calc.status).toBe("unavailable");
    expect(data.sweep.status).toBe("unavailable");
  }, 60_000);

  test("another trade date: the sweep and calculator are unavailable", async () => {
    const data = await bond.fetchFreeCorporateBond(
      NO_KEY,
      new URLSearchParams({ price: "81.375", tradeDate: "2026-11-25" }),
      NOW
    );
    expect(data.calc.status).toBe("unavailable");
    expect(data.sweep.status).toBe("unavailable");
  }, 60_000);

  test("over the wire the error is UNIMPLEMENTED with the mock's message", async () => {
    const client = new ValuationClient(addr, grpc.credentials.createInsecure());
    const err = await new Promise<grpc.ServiceError>((resolve) =>
      client.runValuation(new ValuationRequestProto(), (e) => resolve(e!))
    );
    expect(err.code).toBe(grpc.status.UNIMPLEMENTED);
    expect(err.details).toContain(NOT_RECORDED);
    client.close();
  });

  test("RPCs the page does not use are UNIMPLEMENTED", async () => {
    // Every other method of the two services, called with an empty message.
    const others = [SecurityServiceDef, ValuationServiceDef].flatMap((def) =>
      Object.values(def as Record<string, { path: string; requestStream: boolean; responseStream: boolean }>)
        .filter((m) => !m.requestStream && !m.responseStream)
        .filter((m) => !m.path.endsWith("/RunValuation"))
        .map((m) => m.path)
    );
    expect(others.length).toBeGreaterThan(0);
    const client = new grpc.Client(addr, grpc.credentials.createInsecure());
    for (const path of others) {
      const err = await new Promise<grpc.ServiceError>((resolve) =>
        client.makeUnaryRequest(
          path,
          () => Buffer.alloc(0),
          (b: Buffer) => b,
          {},
          (e) => resolve(e!)
        )
      );
      expect(err.code, path).toBe(grpc.status.UNIMPLEMENTED);
    }
    client.close();
  });
});
