// The REST API over a real loopback server on an ephemeral port: the only
// network path the project allows.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApi } from "../src/api.js";
import { data, sample } from "./helpers.js";

let server: Server;
let base: string;
beforeAll(async () => {
  server = createServer(createApi(data));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const post = (path: string, body: string, type = "text/plain") =>
  fetch(`${base}${path}`, { method: "POST", body, headers: { "content-type": type } });

describe("REST API", () => {
  test("GET /formats lists the three synthetic formats with their mapping and sample", async () => {
    const res = await fetch(`${base}/formats`);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.formats.map((f: { id: string }) => f.id)).toEqual(["vendor-a-csv", "vendor-b-json", "vendor-c-fixed"]);
    expect(body.formats.every((f: { name: string }) => /synthetic/.test(f.name))).toBe(true);
    expect(body.formats[2].mapping["mid (32nds)"]).toMatch(/99-16\+ = 99\.515625/);
  });

  test("POST /normalize with a raw body: the CSV sample's rows", async () => {
    const res = await post("/normalize?format=vendor-a-csv", sample("vendor-a-quotes.csv"), "text/csv");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.summary).toEqual({ rows: 10, normalized: 6, unmapped: 2, rejected: 2, stale: 1 });
    expect(body.rows[0].proto).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  test("POST /normalize?sample= with asOf and maxAgeHours", async () => {
    const res = await post("/normalize?format=vendor-c-fixed&sample=vendor-c-treasuries.txt&asOf=2026-12-05T17:00:00%2B00:00&maxAgeHours=48", "");
    const body = await res.json();
    expect([body.asOf, body.asOfFrom, body.maxAgeHours, body.summary.stale]).toEqual(["2026-12-05T17:00:00Z", "request", 48, 1]);
  });

  test("GET /samples and /samples/:file serve the synthetic files raw", async () => {
    const list = await (await fetch(`${base}/samples`)).json();
    expect(list.synthetic).toBe(true);
    expect(list.samples.map((s: { file: string }) => s.file)).toEqual(["vendor-a-quotes.csv", "vendor-b-closes.json", "vendor-c-treasuries.txt"]);
    const res = await fetch(`${base}/samples/vendor-a-quotes.csv`);
    expect(res.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(await res.text()).toBe(sample("vendor-a-quotes.csv"));
  });

  test("400 for a missing or unknown format, a bad asOf or maxAgeHours, an empty body", async () => {
    const cases = [
      ["/normalize", "x"],
      ["/normalize?format=bloomberg", "x"],
      ["/normalize?format=vendor-a-csv&asOf=yesterday", "x"],
      ["/normalize?format=vendor-a-csv&maxAgeHours=-1", "x"],
      ["/normalize?format=vendor-a-csv", "  "],
    ];
    for (const [path, body] of cases) expect((await post(path, body)).status, path).toBe(400);
  });

  test("422 for an unreadable file; 404, 405 and the OpenAPI document", async () => {
    const bad = await post("/normalize?format=vendor-b-json", "not json");
    expect([bad.status, (await bad.json()).error]).toEqual([422, "cannot read the file: not valid JSON"]);
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    expect((await fetch(`${base}/samples/missing.csv`)).status).toBe(404);
    const wrong = await fetch(`${base}/normalize`);
    expect([wrong.status, wrong.headers.get("allow")]).toEqual([405, "POST"]);
    expect((await (await fetch(`${base}/openapi.json`)).json()).openapi).toBe("3.1.0");
  });
});
