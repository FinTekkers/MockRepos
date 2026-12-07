// The REST API, served on 127.0.0.1 port 0 and called with fetch (loopback
// only; the offline guard is loaded).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApi } from "../src/api.js";
import { TERM, samples } from "./helpers.js";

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

describe("routes", () => {
  test("GET /samples: each sample with its quote and mtm", async () => {
    const { status, body } = await call("/samples");
    expect(status).toBe(200);
    expect(body.samples).toHaveLength(4);
    expect(body.samples[0]).toMatchObject({ id: "ust-10y-term-repo", quote: { end: { repurchasePrice: "23119366.83" } }, mtm: { valuationDate: "2026-11-25" } });
    expect(body.samples[2].quote.end.date).toBe("2026-12-04");
  });
  test("POST /repo/quote with inline terms", async () => {
    const { status, body } = await post("/repo/quote", TERM);
    expect(status).toBe(200);
    expect(body.start.startCash).toBe("23084176.29");
    expect(body.end.repoInterest).toBe("35190.54");
  });
  test("POST /repo/quote by sampleId, with a closeDate override for the open repo", async () => {
    const { body } = await post("/repo/quote", { sampleId: "ust-bill-open-repo", closeDate: "2026-11-25" });
    expect(body.end).toMatchObject({ date: "2026-11-25", days: 7, repoInterest: "76367.24" });
  });
  test("POST /repo/mtm with inline terms", async () => {
    const { status, body } = await post("/repo/mtm", { ...TERM, valuationDate: "2026-11-25", valuationPrice: "95.03125" });
    expect(status).toBe(200);
    expect(body).toMatchObject({ excess: "470411.81", margin: { action: "return", us: "we receive" } });
  });
  test("POST /repo/mtm by sampleId: missing fields come from the sample", async () => {
    const { body } = await post("/repo/mtm", { sampleId: "ust-30y-reverse", valuationPrice: "87.5" });
    expect(body).toMatchObject({ valuationDate: "2026-11-25", minimumTransfer: "100000.00", margin: { action: "call", amount: "496120.10" } });
  });
});

describe("errors", () => {
  test("404 unknown route and unknown sample", async () => {
    expect((await call("/nope")).status).toBe(404);
    const r = await post("/repo/quote", { sampleId: "nope" });
    expect([r.status, r.body.error]).toEqual([404, "no sample trade with id nope"]);
  });
  test("405 with Allow", async () => {
    const r = await call("/repo/quote");
    expect([r.status, r.headers.get("allow")]).toEqual([405, "POST"]);
    expect((await post("/samples", {})).status).toBe(405);
  });
  test("400 bad JSON, empty body, non-object, bad field", async () => {
    expect((await post("/repo/quote", "{")).body.error).toMatch(/not valid JSON/);
    expect((await post("/repo/quote", "")).body.error).toMatch(/must be JSON/);
    expect((await post("/repo/quote", "[1]")).body.error).toMatch(/JSON object/);
    const r = await post("/repo/mtm", { ...TERM, valuationPrice: "95" });
    expect([r.status, r.body.error]).toEqual([400, "valuationDate must be a date as YYYY-MM-DD"]);
  });
  test("413 for a body over 64 KB", async () => {
    expect((await post("/repo/quote", "x".repeat(70 * 1024))).status).toBe(413);
  });
});
