// The page's server load and "book" action against the mock on a loopback
// port (port 0), as `npm run dev` runs them: lookup, validation, booking,
// the ledger's refusals, and the blotter and positions that follow.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type * as grpc from "@grpc/grpc-js";
import { startServer } from "../../../mock-services/src/server";
import { bookTrade, identifierTypeFor, loadBlotterPage, todayInNewYork } from "$lib/server/blotter-page";
import { IdentifierTypeProto } from "../../../shared/ledger";

const NOW = Date.parse("2026-12-07T15:00:00Z");
let server: grpc.Server;

beforeAll(async () => {
  const started = await startServer("127.0.0.1:0");
  server = started.server;
  process.env.MOCK_GRPC_ADDR = `127.0.0.1:${started.port}`;
});
afterAll(() => {
  server.forceShutdown();
  delete process.env.MOCK_GRPC_ADDR;
});

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("blotter page over the mock", () => {
  test("starts with the recorded universe and portfolio, and an empty book", async () => {
    const data = await loadBlotterPage(NOW);
    if (!data.ok) throw new Error(data.error);
    expect(data.portfolio.name).toBe("Test Portfolio 2");
    expect(data.universe.map((u) => [u.identifier, u.productType, u.lastPrice, u.lastPriceDate])).toEqual([
      ["91282CRU7", "TREASURY_NOTE", "100.03125", "2026-11-25"],
      ["91282CRT0", "TREASURY_NOTE", "100.5625", "2026-11-25"],
      ["91282CRX1", "TREASURY_NOTE", "101.4375", "2026-11-25"],
      ["912810UY2", "TREASURY_BOND", "102.375", "2026-11-25"],
      ["SPY", "ETF", "728.080017", "2026-12-04"],
      ["XLK", "ETF", "160.809998", "2026-12-04"],
      ["EUR/USD", "FX_SPOT", "1.1193", "2026-10-09"],
    ]);
    expect(data.universe[0].label).toBe("UST 4.625% 2028-10-31");
    expect(data.today).toBe("2026-12-07");
    expect([data.blotter, data.positions]).toEqual([[], []]);
  });

  test("books a Treasury with the default settle date; the blotter and positions follow", async () => {
    const r = await bookTrade(
      fd({ identifier: "91282cru7", side: "BUY", quantity: "2,000,000", price: "100.05", tradeDate: "2026-12-07", settleDate: "" }),
      NOW
    );
    expect(r.errors).toBeUndefined();
    expect(r.booked).toMatchObject({ side: "BUY", identifier: "91282CRU7", quantity: "2000000", settleDate: "2026-12-08", settleDefaulted: true });
    expect(r.booked!.notional).toBeCloseTo(2_001_000, 6); // 2m × 100.05 / 100
    await bookTrade(fd({ identifier: "91282CRU7", side: "SELL", quantity: "500000", price: "100.1", tradeDate: "2026-12-07", settleDate: "2026-12-08" }), NOW);
    const data = await loadBlotterPage(NOW);
    if (!data.ok) throw new Error(data.error);
    expect(data.blotter.map((b) => `${b.side} ${b.quantity}`)).toEqual(["SELL 500000", "BUY 2000000"]);
    expect(data.positions.map((p) => [p.identifier, p.quantity, p.marketValue])).toEqual([["91282CRU7", 1_500_000, 1_500_468.75]]);
  });

  test("a validation failure is not sent to the ledger", async () => {
    const r = await bookTrade(fd({ identifier: "SPY", side: "BUY", quantity: "10", price: "900", tradeDate: "2026-12-07", settleDate: "" }), NOW);
    expect(r.errors?.price).toMatch(/^Price 900 is 23\.6% from the last price 728\.080017/);
    expect(r.booked).toBeUndefined();
    const unknown = await bookTrade(fd({ identifier: "QQQ", side: "BUY", quantity: "1", price: "1", tradeDate: "2026-12-07", settleDate: "" }), NOW);
    expect(unknown.errors?.identifier).toBe('No security found for "QQQ".');
    const data = await loadBlotterPage(NOW);
    expect(data.ok && data.blotter).toHaveLength(2);
  });

  test("the ledger refuses a sell beyond the position (FAILED_PRECONDITION)", async () => {
    const r = await bookTrade(fd({ identifier: "XLK", side: "SELL", quantity: "10", price: "160", tradeDate: "2026-12-07", settleDate: "" }), NOW);
    expect(r.rejected?.code).toBe("FAILED_PRECONDITION");
    expect(r.rejected?.details).toContain("Trying to close quantity of 10 and 0 available");
  });

  test("helpers: identifier type and New York date", () => {
    expect(identifierTypeFor("912810UY2")).toBe(IdentifierTypeProto.CUSIP);
    expect(identifierTypeFor("eur/usd")).toBe(IdentifierTypeProto.EXCH_TICKER);
    expect(todayInNewYork(Date.parse("2026-12-08T03:00:00Z"))).toBe("2026-12-07");
  });
});
