// The REST API, served on 127.0.0.1 port 0 and called with fetch (loopback
// only; the offline guard is loaded).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createApi } from "../src/api.js";
import { loans } from "./helpers.js";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer(createApi(loans));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function get(path: string, init?: RequestInit) {
  const res = await fetch(base + path, init);
  expect(res.headers.get("content-type")).toMatch(/application\/json/);
  return { status: res.status, body: (await res.json()) as any, headers: res.headers };
}
const post = (path: string, body: unknown) =>
  get(path, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("GET", () => {
  test("/loans lists the sample loans with their payments", async () => {
    const { status, body } = await get("/loans");
    expect(status).toBe(200);
    expect(body.loans).toHaveLength(4);
    expect(body.loans[0]).toEqual({
      id: "mortgage-30y-fixed",
      name: "30-year fixed mortgage, $400,000 at 6.25%",
      kind: "mortgage",
      principal: "400000.00",
      annualRate: "0.0625",
      payment: "2462.87",
    });
  });
  test("/loans/:id", async () => {
    const { status, body } = await get("/loans/bridge-3y-balloon");
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: "bridge-3y-balloon", amortization: "interest-only", prepaymentFee: [{ withinMonths: 12, rate: "0.02" }, { withinMonths: 24, rate: "0.01" }] });
  });
  test("/loans/:id/schedule", async () => {
    const { status, body } = await get("/loans/mortgage-15y-fixed/schedule");
    expect(status).toBe(200);
    expect(body.payment).toBe("2451.25");
    expect(body.rows).toHaveLength(180);
    expect(body.rows.at(-1).balance).toBe("0.00");
    expect(body.comparison).toBeUndefined();
  });
  test("/loans/:id/schedule?extra=&lump=&lumpAt=", async () => {
    const { status, body } = await get("/loans/mortgage-30y-fixed/schedule?extra=200&lump=10000&lumpAt=1");
    expect(status).toBe(200);
    expect(body.rows[0].extra).toBe("10200.00");
    expect(body.comparison.periodsSaved).toBeGreaterThan(60);
  });
  test("/loans/:id/payoff?date=&goodThrough=", async () => {
    const { status, body } = await get("/loans/bridge-3y-balloon/payoff?date=2026-12-07&goodThrough=2026-12-14");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      principal: "250000.00",
      accruedInterest: "1451.39",
      prepaymentFee: { amount: "5000.00" },
      total: "256451.39",
      goodThrough: { date: "2026-12-14", total: "256913.19" },
    });
  });
  test("/openapi.json lists every route", async () => {
    const { status, body } = await get("/openapi.json");
    expect(status).toBe(200);
    expect(Object.keys(body.paths)).toEqual(["/loans", "/loans/{id}", "/loans/{id}/schedule", "/loans/{id}/payoff", "/loans/quote", "/openapi.json"]);
  });
});

describe("POST /loans/quote", () => {
  test("ad-hoc terms -> schedule", async () => {
    const { status, body } = await post("/loans/quote", {
      kind: "mortgage", principal: "400000", annualRate: "0.0625", termPeriods: 360, fundingDate: "2026-01-15",
    });
    expect(status).toBe(200);
    expect(body.loan).toMatchObject({ id: "quote", firstPaymentDate: "2026-02-15", dayCount: "THIRTY_360_US" });
    expect(body.payment).toBe("2462.87");
    expect(body.rows).toHaveLength(360);
  });
  test("with extra principal in the body", async () => {
    const { body } = await post("/loans/quote", {
      principal: 20000, annualRate: 0.07, termPeriods: 48, fundingDate: "2026-01-01", extra: "100",
    });
    expect(body.comparison.actualPayments).toBeLessThan(48);
  });
});

describe("errors", () => {
  test.each([
    ["/loans/nope", 404, /no loan with id nope/],
    ["/loans/nope/schedule", 404, /no loan/],
    ["/loans/nope/payoff?date=2026-12-07", 404, /no loan/],
    ["/nothing", 404, /no route/],
    ["/loans/mortgage-30y-fixed/other", 404, /no route/],
    ["/loans/mortgage-30y-fixed/payoff", 400, /date is required/],
    ["/loans/mortgage-30y-fixed/payoff?date=tomorrow", 400, /YYYY-MM-DD/],
    ["/loans/mortgage-30y-fixed/payoff?date=2020-01-01", 400, /before the loan was funded/],
    ["/loans/mortgage-30y-fixed/schedule?extra=-5", 400, /extra must be an amount greater than 0/],
    ["/loans/mortgage-30y-fixed/schedule?extra=abc", 400, /extra must be an amount/],
    ["/loans/mortgage-30y-fixed/schedule?lump=1000", 400, /lumpAt/],
    ["/loans/mortgage-30y-fixed/schedule?lump=1000&lumpAt=999", 400, /lumpAt must be a payment number/],
  ])("GET %s -> %i", async (path, status, msg) => {
    const res = await get(path);
    expect(res.status).toBe(status);
    expect(res.body.error).toMatch(msg);
  });
  test("bad quote bodies -> 400", async () => {
    expect((await post("/loans/quote", "{not json")).body.error).toMatch(/not valid JSON/);
    expect((await post("/loans/quote", "")).status).toBe(400);
    const r = await post("/loans/quote", { principal: "1000", annualRate: "0.05", termPeriods: 12 });
    expect(r).toMatchObject({ status: 400, body: { error: "fundingDate must be a date as YYYY-MM-DD" } });
  });
  test("wrong method -> 405 with Allow", async () => {
    const r = await get("/loans/quote");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
    expect((await post("/loans", {})).status).toBe(405);
  });
  test("body over 64 KB -> 413", async () => {
    const r = await post("/loans/quote", JSON.stringify({ notes: "x".repeat(70 * 1024) }));
    expect(r.status).toBe(413);
  });
});
