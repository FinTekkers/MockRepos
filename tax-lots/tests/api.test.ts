// The REST API, served on 127.0.0.1 port 0 and called with fetch (loopback
// only; the offline guard is loaded).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApi } from "../src/api.js";
import { book } from "./helpers.js";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer(createApi(book));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function get(path: string, init?: RequestInit) {
  const res = await fetch(base + path, init);
  expect(res.headers.get("content-type")).toMatch(/application\/json/);
  return { status: res.status, body: (await res.json()) as any, headers: res.headers };
}
const post = (body: unknown) =>
  get("/simulate-sale", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("GET /lots", () => {
  test("FIFO at the synthetic marks", async () => {
    const { status, body } = await get("/lots");
    expect(status).toBe(200);
    expect(body.method).toBe("FIFO");
    expect(body.asOf).toBe("2026-11-25");
    expect(body.lots[0]).toEqual({
      lotId: "aapl-3", ticker: "AAPL", openDate: "2025-02-14", quantity: "40", costPerShare: "210.0000", cost: "8400.00",
      price: "235.00", marketValue: "9400.00", unrealized: "1000.00", term: "long",
    });
    expect(body.totals).toEqual({ cost: "23200.00", marketValue: "26900.00", unrealized: "3700.00", unrealizedShortTerm: "100.00", unrealizedLongTerm: "3600.00" });
    expect(body.prices.AAPL.source).toMatch(/synthetic/);
  });
  test("method, price override and asOf", async () => {
    const { body } = await get("/lots?method=average&price=AAPL:200,NVDA:100");
    expect(body.byTicker[0]).toEqual({ ticker: "AAPL", quantity: "40", cost: "6900.20", averageCost: "172.5050", marketValue: "8000.00", unrealized: "1099.80" });
    expect(body.prices.AAPL).toEqual({ price: "200.00", source: "query" });
    const early = await get("/lots?asOf=2025-01-31");
    expect(early.body.lots.map((l: any) => l.lotId)).toEqual(["aapl-1", "aapl-2", "msft-1", "nvda-1", "nvda-2", "nvda-3"]);
    expect(early.body.lots.find((l: any) => l.lotId === "aapl-1").term).toBe("long");
  });
  test.each([
    ["/lots?method=LOFO", /method must be one of/],
    ["/lots?price=AAPL", /TICKER:PRICE/],
    ["/lots?price=AAPL:-3", /greater than 0/],
    ["/lots?asOf=2025-13-01", /not a real date/],
  ])("%s is a 400", async (path, err) => {
    const { status, body } = await get(path);
    expect(status).toBe(400);
    expect(body.error).toMatch(err);
  });
});

describe("GET /realized", () => {
  test("2025 FIFO totals and the wash-sale flag", async () => {
    const { status, body } = await get("/realized?year=2025&method=FIFO");
    expect(status).toBe(200);
    expect(body.rows).toHaveLength(5);
    expect(body.totals).toEqual({
      shortTerm: { proceeds: "21149.80", basis: "22050.00", gain: "-900.20" },
      longTerm: { proceeds: "23899.00", basis: "17401.00", gain: "6498.00" },
      total: { proceeds: "45048.80", basis: "39451.00", gain: "5597.80" },
      washSaleFlags: 1,
    });
    expect(body.rows.find((r: any) => r.saleId === "msft-2")).toMatchObject({ gain: "-1600.00", washSale: true, washSaleBuys: ["msft-3"] });
  });
  test("all years, SPECIFIC", async () => {
    const { body } = await get("/realized?method=specific");
    expect(body.year).toBeNull();
    expect(body.rows.filter((r: any) => r.selection === "SPECIFIC").map((r: any) => r.saleId)).toEqual(["nvda-4", "nvda-4", "aapl-5"]);
  });
  test("a year with no sales is all zeros", async () => {
    const { body } = await get("/realized?year=2024");
    expect(body.rows).toEqual([]);
    expect(body.totals.total.gain).toBe("0.00");
  });
  test("bad year is a 400", async () => {
    expect((await get("/realized?year=25")).status).toBe(400);
  });
});

describe("POST /simulate-sale", () => {
  test("sale, rows, totals and a per-method comparison", async () => {
    const { status, body } = await post({ ticker: "NVDA", quantity: "30", price: "170", date: "2026-12-07" });
    expect(status).toBe(200);
    expect(body.method).toBe("FIFO");
    expect(body.totals.total.gain).toBe("725.00");
    expect(body.compare).toEqual([
      { method: "FIFO", shortTerm: "-25.00", longTerm: "750.00", total: "725.00", washSaleFlags: 0 },
      { method: "LIFO", shortTerm: "0.00", longTerm: "2250.00", total: "2250.00", washSaleFlags: 0 },
      { method: "HIFO", shortTerm: "0.00", longTerm: "2250.00", total: "2250.00", washSaleFlags: 0 },
      { method: "AVERAGE", shortTerm: "200.00", longTerm: "1000.00", total: "1200.00", washSaleFlags: 0 },
    ]);
  });
  test("lots imply SPECIFIC; fees come off the proceeds", async () => {
    const { body } = await post({ ticker: "NVDA", quantity: "10", price: "170", date: "2026-12-07", fees: "1.50", lots: [{ lot: "nvda-5", quantity: "10" }] });
    expect(body.method).toBe("SPECIFIC");
    expect(body.rows[0]).toMatchObject({ lotId: "nvda-5", proceeds: "1698.50", basis: "1750.00", gain: "-51.50", term: "short", washSale: false });
    expect(body.compare.map((c: any) => c.method)).toEqual(["FIFO", "LIFO", "HIFO", "SPECIFIC", "AVERAGE"]);
  });
  test.each([
    [{ ticker: "NVDA", quantity: "500", price: "1", date: "2026-12-07" }, /only 45 are held/],
    [{ ticker: "NVDA", quantity: "1", price: "1", date: "2026-12-07", method: "SPECIFIC" }, /needs lots/],
    [{ ticker: "NVDA", quantity: "1", price: "1" }, /date must be a date/],
    [{ ticker: "nvda", quantity: "1", price: "1", date: "2026-12-07" }, /ticker/],
    ["[1]", /JSON object/],
    ["{", /JSON object/],
  ])("%j is a 400", async (body, err) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(err);
  });
  test("body over 64 KB is a 413", async () => {
    expect((await post({ pad: "x".repeat(70_000) })).status).toBe(413);
  });
});

describe("other routes", () => {
  test("/transactions is flagged synthetic", async () => {
    const { body } = await get("/transactions");
    expect(body.synthetic).toBe(true);
    expect(body.transactions).toHaveLength(15);
  });
  test("/openapi.json lists the routes", async () => {
    const { body } = await get("/openapi.json");
    expect(Object.keys(body.paths)).toEqual(["/transactions", "/lots", "/realized", "/simulate-sale"]);
  });
  test("404 and 405", async () => {
    expect((await get("/nope")).status).toBe(404);
    const r = await get("/lots", { method: "POST" });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("GET");
    expect((await get("/simulate-sale")).headers.get("allow")).toBe("POST");
  });
});
