// The page's server side end to end over loopback gRPC: a mock server on an
// ephemeral 127.0.0.1 port (the one network path the project allows), the
// route's load and its "trade" action reading from it. The book must be the
// recorded one, valued exactly as recorded, and the monitor and safeguard
// must act on it.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { DATA_DIR, loadStore, readLines } from "../../../mock-services/src/store";
import { createAlertLog } from "$lib/server/alerts";
import { loadRiskPage, resetBooks, tryTrade, type RiskPageData } from "$lib/server/risk-page";
import { selectPositions, heldPosition, TOP_N } from "$lib/server/book";
import * as route from "../routes/+page.server";

const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const valuations = readLines(join(DATA_DIR, "valuation.jsonl"));
let server: grpc.Server;
let outbox: string;
let log = createAlertLog(() => "off");

beforeAll(async () => {
  const started = await startServer("127.0.0.1:0", loadStore());
  server = started.server;
  process.env.MOCK_GRPC_ADDR = `127.0.0.1:${started.port}`;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

beforeEach(() => {
  outbox = mkdtempSync(join(tmpdir(), "risk-outbox-"));
  log = createAlertLog(() => outbox);
});

afterAll(() => {
  server?.forceShutdown();
  rmSync(outbox, { recursive: true, force: true });
  delete process.env.MOCK_GRPC_ADDR;
  vi.restoreAllMocks();
});

async function page(): Promise<Extract<RiskPageData, { ok: true }>> {
  const data = await loadRiskPage(log);
  if (!data.ok) throw new Error(data.error);
  return data;
}

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};

describe("load over the mock", () => {
  test("the book is the recorded selection, valued as recorded", async () => {
    const data = await page();
    expect(data.book.asOf).toBe(index.asOf);
    expect(data.book.rows).toHaveLength(TOP_N);
    expect(data.book.rows.filter((r) => r.unvalued)).toEqual([]);
    // Row by row: the valuation service's exact strings.
    expect(data.book.rows.map((r) => [r.cusip, r.raw.quantity, r.raw.price, r.raw.dv01, r.raw.marketValue])).toEqual(
      valuations.map((v) => [v.ids, v.directedQuantity, v.cleanPrice, v.measureResults.DV01, v.measureResults.MARKET_VALUE])
    );
    expect(data.book.selection).toBe(index.selection.text);
  });

  test("the selection: valued product types, live, largest face first", () => {
    const held = loadStore().positionSearch.positions.map(heldPosition);
    const picked = selectPositions(held, index.asOf);
    expect(picked).toHaveLength(TOP_N);
    expect(new Set(picked.map((p) => p.productType))).toEqual(new Set(["TREASURY_NOTE", "TREASURY_BOND", "TBILL"]));
    expect(picked.every((p) => p.maturity > index.asOf)).toBe(true);
    const faces = picked.map((p) => Number(p.quantity));
    expect([...faces].sort((a, b) => b - a)).toEqual(faces);
  });

  test("the monitor over data/limits.json: DV01 warns, one security breaches", async () => {
    const data = await page();
    expect(data.limits.map((l) => [l.limit.id, l.status])).toEqual([
      ["portfolio-dv01", "WARN"],
      ["security-dv01", "BREACH"],
      ["product-type-concentration", "OK"],
      ["modified-duration", "OK"],
    ]);
    const perSec = data.limits[1];
    expect(perSec.checks.filter((c) => c.status === "BREACH").map((c) => c.subject)).toEqual(["912810QU5", "912810QE1"]);
    expect(data.summary.dv01).toBeCloseTo(
      valuations.reduce((s, v) => s + Number(v.measureResults.DV01), 0),
      2
    );
  });

  test("breaches go to the alert log once", async () => {
    await page();
    const data = await page();
    expect(data.alerts.map((a) => [a.kind, a.subject])).toEqual([
      ["LIMIT_BREACHED", "912810QE1"],
      ["LIMIT_BREACHED", "912810QU5"],
    ]);
    expect(readFileSync(join(outbox, "alerts.jsonl"), "utf8").trim().split("\n")).toHaveLength(2);
  });

  test("with the mock down, the page says the book is unavailable", async () => {
    resetBooks();
    const addr = process.env.MOCK_GRPC_ADDR;
    process.env.MOCK_GRPC_ADDR = "127.0.0.1:1";
    try {
      const data = await loadRiskPage(log);
      expect(data.ok).toBe(false);
      if (!data.ok) expect(data.error).toMatch(/unavailable/);
    } finally {
      process.env.MOCK_GRPC_ADDR = addr;
      resetBooks();
    }
  });
});

describe("the trade action (safeguard)", () => {
  const id = async (cusip: string) => (await page()).book.rows.find((r) => r.cusip === cusip)!.securityId;

  test("buying more of a security over its DV01 limit is rejected and logged", async () => {
    const r = await tryTrade(form({ securityId: await id("912810QU5"), side: "BUY", quantity: "100000000" }), log);
    expect(r.decision?.accepted).toBe(false);
    expect(r.decision?.reasons).toHaveLength(1);
    expect(r.decision?.reasons[0]).toMatch(/^Worsens a breach of DV01 per security \(912810QU5\)/);
    const logged = log.list().filter((a) => a.kind === "TRADE_REJECTED");
    expect(logged).toHaveLength(1);
    expect(logged[0].trade).toMatchObject({ cusip: "912810QU5", side: "BUY", quantity: 100_000_000 });
  });

  test("selling it (reducing the breach) is accepted", async () => {
    const r = await tryTrade(form({ securityId: await id("912810QU5"), side: "SELL", quantity: "1000000000" }), log);
    expect(r.decision).toMatchObject({ accepted: true, reasons: [] });
    expect(log.list().filter((a) => a.kind === "TRADE_REJECTED")).toEqual([]);
  });

  test("a small trade within the limits is accepted", async () => {
    const r = await tryTrade(form({ securityId: await id("912828YS3"), side: "BUY", quantity: "1000000000" }), log);
    expect(r.decision?.accepted).toBe(true);
  });

  test("a trade that would push portfolio DV01 over its limit is rejected", async () => {
    // $689M → over $800M: a 30-year bond's DV01 is ~$0.9 per $1,000 face.
    const r = await tryTrade(form({ securityId: await id("912810SY5"), side: "BUY", quantity: "150000000000" }), log);
    expect(r.decision?.accepted).toBe(false);
    expect(r.decision?.reasons.some((x) => x.startsWith("Creates a breach of Portfolio DV01"))).toBe(true);
  });

  test("the route's action answers 400 with the reason for bad input", async () => {
    const request = new Request("http://127.0.0.1/?/trade", {
      method: "POST",
      body: form({ securityId: await id("912828YS3"), side: "BUY", quantity: "-1" }),
    });
    const result = (await route.actions.trade({ request })) as any;
    expect(result.status).toBe(400);
    expect(result.data.error).toMatch(/positive face amount/);
  });
});
