// The page's server load end to end over loopback gRPC: a mock server on an
// ephemeral 127.0.0.1 port (the one network path the project allows), and
// ui-service's fetchFreeTips (web/src/lib/server/free-tips.ts) reading from
// it. The result must equal data/load.json, the same load run against the
// live services when the data was recorded. Then the calculator grid over
// the same wire: a recorded input answers, any other gets
// "input not in the mock recording".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../src/server";
import { DATA_DIR, loadStore } from "../src/store";
import { NOT_RECORDED } from "../src/services";

const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const liveLoad = JSON.parse(readFileSync(join(DATA_DIR, "load.json"), "utf8"));
let server: grpc.Server;
let tips: typeof import("$lib/server/free-tips");
let valuation: typeof import("$lib/valuation");
let security: typeof import("$lib/security");
let cpi: typeof import("$lib/cpi");

beforeAll(async () => {
  const started = await startServer("127.0.0.1:0", loadStore());
  server = started.server;
  // Read by $lib/grpc-auth on import.
  process.env.MOCK_GRPC_ADDR = `127.0.0.1:${started.port}`;
  tips = await import("$lib/server/free-tips");
  valuation = await import("$lib/valuation");
  security = await import("$lib/security");
  cpi = await import("$lib/cpi");
});

afterAll(() => server?.forceShutdown());

describe("/free/tips over the mock", () => {
  test("the page load equals the live load recorded with the data", async () => {
    const data = await tips.fetchFreeTips("mockrepos-no-key", new Date(index.today));
    expect(data).toEqual(liveLoad);
  }, 60_000);

  test("on the recording day itself the price is over 7 days old, as on the live page then", async () => {
    // The live page on 3 Dec 2026 showed the security only: FedInvest's
    // latest price (25 Nov) was outside the 7-day lookback.
    const data = await tips.fetchFreeTips("mockrepos-no-key", new Date(index.recordedAt));
    expect(data.security).toEqual(liveLoad.security);
    expect(data.price.ok).toBe(false);
    expect(data.valuation.ok).toBe(false);
    expect(data.projection.ok).toBe(false);
  }, 60_000);

  test("the calculator grid answers recorded inputs only", async () => {
    const proto = await security.FetchSecurityProtoByCusip(tips.FREE_TIPS_CUSIP, "k");
    const view = tips.securityView(proto)!;
    const date = liveLoad.price.data.date;
    const { readings } = await cpi.fetchCpiReadings(date, "k");
    const inputs = (price: string) => ({
      mode: "cusip" as const,
      cusip: view.cusip,
      price,
      cpiReadings: readings!,
      settlementDate: date,
    });
    const opts = (rate?: string) => ({
      security: proto,
      directedQuantity: view.faceValue,
      ...(rate === undefined ? {} : { assumedInflationRate: rate }),
    });

    const atPar = await valuation.RunTipsMeasures(inputs("100"), tips.FREE_TIPS_MEASURES, "k", opts());
    expect("error" in atPar).toBe(false);
    if (!("error" in atPar)) expect(atPar.values.size).toBe(5);

    const at4 = await valuation.RunTipsMeasures(
      inputs(liveLoad.price.data.value),
      tips.FREE_TIPS_PROJECTION_MEASURES,
      "k",
      opts("4")
    );
    expect("error" in at4 ? at4.error : at4.cashflows.length).toBe(20);

    const offGrid = await valuation.RunTipsMeasures(inputs("99.5"), tips.FREE_TIPS_MEASURES, "k", opts());
    expect("error" in offGrid && offGrid.error).toContain(NOT_RECORDED);
  }, 60_000);
});
