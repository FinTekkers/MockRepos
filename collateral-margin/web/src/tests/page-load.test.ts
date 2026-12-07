// The page's server load over gRPC against the mock server on an ephemeral
// loopback port, with the recorded data/ and the illustrative agreements.
// The expected amounts were re-computed independently in Python (README).
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/grpc";
import { loadMarginPage } from "$lib/server/treasuries";
import type { MarginPageData } from "$lib/margin/types";

let stop: () => void;
let searches: Searches;
let data: MarginPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadMarginPage(searches);
});
afterAll(() => stop?.());

const row = (date: string, id: string) => data.days[data.dates.indexOf(date)].find((c) => c.id === id)!;

describe("loadMarginPage", () => {
  test("two dates, newest first; three counterparties; every position priced", () => {
    expect(data.error).toBeUndefined();
    expect(data.dates).toEqual(["2026-11-25", "2026-11-18"]);
    expect(data.days.map((d) => d.map((c) => c.id))).toEqual([
      ["cpty-a", "cpty-b", "cpty-c"],
      ["cpty-a", "cpty-b", "cpty-c"],
    ]);
    expect(data.days.flat().every((c) => c.missing.length === 0 && c.positions.length === 4)).toBe(true);
  });

  test("25 Nov: A is called 3,010,000; B's deficit is under its MTA; C gets 4,400,000 back", () => {
    expect(row("2026-11-25", "cpty-a").call).toMatchObject({
      required: "62500000.00",
      collateralValue: "59496450.04",
      excess: "-3003549.96",
      action: "call",
      amount: "3010000.00",
    });
    expect(row("2026-11-25", "cpty-a").marketValue).toBe("60175441.38");
    expect(row("2026-11-25", "cpty-b").call).toMatchObject({ excess: "-176948.12", action: "none", note: "below the minimum transfer amount" });
    expect(row("2026-11-25", "cpty-c").call).toMatchObject({ required: "29000000.00", excess: "4430369.04", action: "return", amount: "4400000.00" });
  });

  test("18 Nov: calls on A (1,640,000) and B (900,000), a return to C (1,500,000)", () => {
    expect(["cpty-a", "cpty-b", "cpty-c"].map((id) => [row("2026-11-18", id).call.action, row("2026-11-18", id).call.amount])).toEqual([
      ["call", "1640000.00"],
      ["call", "900000.00"],
      ["return", "1500000.00"],
    ]);
  });

  test("buckets: 10-year note in note 5-10y, 30-year bond in bond 20-30y", () => {
    const b = row("2026-11-25", "cpty-b").positions.find((p) => p.cusip === "91282CPZ8")!;
    const c = row("2026-11-25", "cpty-c").positions.find((p) => p.cusip === "912810UR7")!;
    expect([b.bucket, b.haircut, c.bucket, c.haircut]).toEqual(["note 5-10y", "0.03", "bond 20-30y", "0.07"]);
  });

  test("the change: prices rose, every pool gained value", () => {
    expect(data.changes.map((c) => [c.id, c.collateralValue, c.signedAmount])).toEqual([
      ["cpty-a", "127822.92", "1370000.00"],
      ["cpty-b", "634474.28", "-900000.00"],
      ["cpty-c", "877602.07", "-2900000.00"],
    ]);
  });

  test("a failed read becomes the page's error, not a crash", async () => {
    const broken: Searches = { ...searches, price: () => Promise.reject(new Error("price-service down")) };
    const d = await loadMarginPage(broken);
    expect(d).toMatchObject({ dates: [], days: [], error: "price-service down" });
  });
});
