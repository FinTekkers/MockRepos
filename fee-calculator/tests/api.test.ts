// The REST API, served on 127.0.0.1 port 0 and called with fetch (loopback
// only; the offline guard is loaded).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApi } from "../src/api.js";
import { samples } from "./helpers.js";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer(createApi(samples));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function call(path: string, init?: RequestInit) {
  const res = await fetch(base + path, init);
  expect(res.headers.get("content-type")).toMatch(/application\/json/);
  return { status: res.status, body: (await res.json()) as any, headers: res.headers };
}
const post = (path: string, body: unknown) =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("GET", () => {
  test("/samples lists the synthetic paths", async () => {
    const { status, body } = await call("/samples");
    expect(status).toBe(200);
    expect(body.note).toMatch(/SYNTHETIC/);
    expect(body.samples.map((s: any) => s.id)).toEqual(["loss-then-recovery", "hurdle-year", "monthly-2y", "daily-2025h1"]);
    expect(body.samples[1]).toMatchObject({ observations: 2, first: { date: "2024-12-31", nav: "100000000.00" }, last: { date: "2025-12-31", nav: "109000000.00" } });
  });
  test("/samples/:id returns the observations", async () => {
    const { status, body } = await call("/samples/loss-then-recovery");
    expect(status).toBe(200);
    expect(body.navs.map((p: any) => p.nav)).toEqual(["100000000.00", "120000000.00", "108000000.00", "124200000.00"]);
  });
  test("/openapi.json lists every route", async () => {
    const { body } = await call("/openapi.json");
    expect(Object.keys(body.paths)).toEqual(["/samples", "/samples/{id}", "/fees/management", "/fees/performance", "/openapi.json"]);
  });
});

describe("POST /fees/management", () => {
  test("daily accrual on a sample", async () => {
    const { status, body } = await post("/fees/management", { sample: "daily-2025h1", annualRate: "0.015" });
    expect(status).toBe(200);
    expect(body).toMatchObject({ sample: "daily-2025h1", method: "daily", dayCount: "ACT_365_FIXED", totalFee: "1891827.10" });
  });
  test("quarterly on ending AUM, inline navs", async () => {
    const { status, body } = await post("/fees/management", {
      navs: [{ date: "2024-12-31", nav: "100000000" }, { date: "2025-03-31", nav: "120000000" }],
      annualRate: 0.01,
      method: "quarterly",
      aum: "ending",
    });
    expect(status).toBe(200);
    expect(body.sample).toBeUndefined();
    expect(body.quarters[0]).toMatchObject({ quarter: "2025-Q1", aum: "120000000.00", fee: "300000.00" });
  });
});

describe("POST /fees/performance", () => {
  test("HWM through a loss year", async () => {
    const { status, body } = await post("/fees/performance", { sample: "loss-then-recovery", rate: "0.20" });
    expect(status).toBe(200);
    expect(body.periods.map((p: any) => p.fee)).toEqual(["4000000.00", "0.00", "812000.00"]);
    expect(body.notes[0]).toMatch(/Equalisation and series accounting .* out of scope/);
  });
  test("soft hurdle with catch-up", async () => {
    const { body } = await post("/fees/performance", { sample: "hurdle-year", rate: "0.20", hurdle: { type: "soft", rate: "0.08" }, catchUp: "1" });
    expect(body).toMatchObject({ hurdle: { type: "soft", rate: "0.08" }, catchUp: "1", totalFee: "1000000.00" });
  });
});

describe("errors", () => {
  test("400s name the field", async () => {
    expect(await post("/fees/performance", { sample: "hurdle-year" })).toMatchObject({ status: 400, body: { error: "rate must be a number (a decimal string is best)" } });
    expect(await post("/fees/management", { annualRate: "0.01" })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/navs .* or sample is required/) } });
    expect(await post("/fees/management", "{nope")).toMatchObject({ status: 400, body: { error: "request body is not valid JSON" } });
    expect(await post("/fees/management", "[1]")).toMatchObject({ status: 400, body: { error: "request body must be a JSON object" } });
    expect((await post("/fees/management", "")).status).toBe(400);
  });
  test("404 for an unknown sample or route", async () => {
    expect(await post("/fees/performance", { sample: "nope", rate: "0.2" })).toMatchObject({ status: 404, body: { error: "no sample with id nope" } });
    expect((await call("/samples/nope")).status).toBe(404);
    expect((await call("/fees")).status).toBe(404);
  });
  test("405 with Allow for the wrong method", async () => {
    const r = await call("/fees/performance");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
    expect((await post("/samples", {})).headers.get("allow")).toBe("GET");
  });
  test("413 for a body over 1 MB", async () => {
    const { status } = await post("/fees/management", "x".repeat(1024 * 1024 + 10));
    expect(status).toBe(413);
  });
});
