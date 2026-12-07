// The page's server load over a real (loopback) mock gRPC server, then the
// default ladder the page renders from it.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch } from "$lib/server/grpc";
import { LADDER_DATE, loadLadderPage } from "$lib/server/treasuries";
import { buildLadder } from "$lib/ladder/ladder";
import type { LadderPageData } from "$lib/curve/types";

let stop: () => void;
let data: LadderPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  data = await loadLadderPage({ security: createSecuritySearch(addr), price: createPriceSearch(addr) });
});
afterAll(() => stop?.());

describe("loadLadderPage", () => {
  test("the Treasuries and every price on 25 Nov 2026", () => {
    expect(data.error).toBeUndefined();
    expect(data.date).toBe(LADDER_DATE);
    expect(data.securities).toHaveLength(405);
    expect(data.quotes).toHaveLength(414);
  });

  test("the page's default ladder from the loaded data matches verify.py", () => {
    const l = buildLadder(data.securities, data.quotes, data.date, {
      amount: 100_000,
      startYear: 2027,
      rungs: 5,
      sizing: "equal-par",
    });
    expect(l.cost).toBeCloseTo(99_532.07, 2);
    expect(l.ladderYield).toBeCloseTo(0.0461426, 7);
  });

  test("a dead server gives an error, not an exception", async () => {
    const dead = "127.0.0.1:1";
    const r = await loadLadderPage({ security: createSecuritySearch(dead), price: createPriceSearch(dead) });
    expect(r.error).toBeTruthy();
    expect(r.securities).toEqual([]);
  });
});
