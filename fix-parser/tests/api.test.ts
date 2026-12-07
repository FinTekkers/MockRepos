// The REST API, served on 127.0.0.1 port 0 and called with fetch (loopback
// only; the offline guard is loaded).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApi } from "../src/api.js";
import { SOH } from "../src/fix/parse.js";
import { sample, sampleFile } from "./helpers.js";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer(createApi(sampleFile));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function call(path: string, init?: RequestInit) {
  const res = await fetch(base + path, init);
  expect(res.headers.get("content-type")).toMatch(/application\/json/);
  return { status: res.status, body: (await res.json()) as any, headers: res.headers };
}
const postJson = (path: string, body: unknown) =>
  call(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const postText = (path: string, text: string) =>
  call(path, { method: "POST", headers: { "content-type": "text/plain" }, body: text });

describe("POST /parse", () => {
  test("takes the raw message as text/plain", async () => {
    const { status, body } = await postText("/parse", sample("order-cancel-request").message);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      delimiter: "|",
      msgType: "F",
      bodyLength: { declared: 172, computed: 172 },
      checksum: { declared: "246", computed: "246" },
    });
    expect(body.fields).toHaveLength(15);
  });

  test("takes JSON { message } with SOH, or { sample }", async () => {
    const soh = sample("new-order-single-limit").message.replaceAll("|", SOH);
    expect((await postJson("/parse", { message: soh })).body.delimiter).toBe("SOH");
    expect((await postJson("/parse", { sample: "new-order-single-market-soh" })).body.msgTypeName).toBe(
      "NewOrderSingle",
    );
  });

  test("400 for an unreadable message", async () => {
    const { status, body } = await postText("/parse", "hello world");
    expect(status).toBe(400);
    expect(body.error).toBe("cannot parse the message: no field delimiter found: use SOH (\\x01) or '|'");
  });
});

describe("POST /validate", () => {
  test("200 with valid: true and the computed lengths", async () => {
    const { status, body } = await postJson("/validate", { sample: "execution-report-partial-fill" });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      valid: true,
      msgType: "8",
      msgTypeName: "ExecutionReport",
      errors: [],
      bodyLength: { declared: 322, computed: 322 },
    });
  });

  test("200 with valid: false and the errors for a broken message", async () => {
    const { status, body } = await postText("/validate", sample("bad-checksum").message);
    expect(status).toBe(200);
    expect(body.valid).toBe(false);
    expect(body.errors).toEqual([
      { code: "CHECKSUM", tag: 10, message: "CheckSum(10) is 000 but the bytes sum to 162" },
    ]);
    expect(body.checksum).toEqual({ declared: "000", computed: "162" });
  });
});

describe("POST /to-transaction", () => {
  test("200 with the transaction, base64 proto and the mapping lists", async () => {
    const { status, body } = await postJson("/to-transaction", { sample: "execution-report-bond-fill" });
    expect(status).toBe(200);
    expect(body.transaction).toMatchObject({
      transactionType: "SELL",
      quantity: "1000000",
      price: { price: "99.84375", priceType: "PERCENTAGE" },
    });
    expect(body.proto).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(body.mapped.length).toBeGreaterThan(5);
    expect(body.unmapped.length).toBeGreaterThan(5);
    expect(body.notSet.length).toBeGreaterThan(5);
  });

  test("422 for a valid message that is not a fill, and with validation for an invalid one", async () => {
    const ack = await postJson("/to-transaction", { sample: "execution-report-new" });
    expect(ack.status).toBe(422);
    expect(ack.body.error).toMatch(/not a fill/);
    expect(ack.body.validation).toBeUndefined();
    const bad = await postJson("/to-transaction", { sample: "missing-required-tags" });
    expect(bad.status).toBe(422);
    expect(bad.body.validation.errors).toHaveLength(3);
  });
});

describe("samples, openapi and errors", () => {
  test("GET /samples lists the synthetic samples; /samples/:name returns one", async () => {
    const list = await call("/samples");
    expect(list.body.synthetic).toBe(true);
    expect(list.body.samples).toHaveLength(sampleFile.samples.length);
    expect(list.body.samples[0].message).toBeUndefined();
    const one = await call("/samples/order-cancel-request");
    expect(one.body).toMatchObject({
      synthetic: true,
      name: "order-cancel-request",
      message: sample("order-cancel-request").message,
    });
  });

  test("GET /openapi.json describes the three POST routes", async () => {
    const { status, body } = await call("/openapi.json");
    expect(status).toBe(200);
    expect(Object.keys(body.paths)).toEqual(expect.arrayContaining(["/parse", "/validate", "/to-transaction"]));
  });

  test("400, 404, 405 and 413", async () => {
    expect((await postJson("/parse", "{nope")).status).toBe(400);
    expect((await postJson("/parse", { foo: 1 })).body.error).toMatch(/needs "message"/);
    expect((await postText("/parse", "")).status).toBe(400);
    expect((await postJson("/parse", { sample: "nope" })).status).toBe(404);
    expect((await call("/nope")).status).toBe(404);
    const wrong = await call("/parse");
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get("allow")).toBe("POST");
    expect((await postText("/parse", "8=FIX.4.4|" + "58=x|".repeat(14000))).status).toBe(413);
  });
});
