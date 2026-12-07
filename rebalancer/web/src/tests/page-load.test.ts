/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * figures the page renders from it. Expected trades and drifts come from an
 * independent Python computation over data/account.json, data/targets.json
 * and the price lines' readable "price" fields (scripts/check_figures.py;
 * README, Verification).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadRebalancer } from "$lib/server/rebalancer";
import { monthEnds, needsRebalance, pricesOn, proposeTrades, snapshot, type Mode } from "$lib/rebal/rebalance";
import type { RebalPageData, Settings } from "$lib/rebal/types";

let stop: () => void;
let data: RebalPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadRebalancer(searches);
});
afterAll(() => stop?.());

const brief = (trades: { side: string; shares: number; ticker: string }[]) => trades.map((t) => `${t.side} ${t.shares} ${t.ticker}`);
const prices = (date: string) => Object.fromEntries(Object.entries(pricesOn(data.closes, date)).map(([t, p]) => [t, p.close]));
const run = (date: string, over: Partial<Settings>, mode: Mode) => {
  const st = { ...data.settings, ...over };
  const p = prices(date);
  return { before: snapshot(data.account.holdings, data.account.cash, p, st), proposal: proposeTrades(data.account.holdings, data.account.cash, p, st, mode) };
};
const pts = (s: ReturnType<typeof snapshot>) => s.rows.map((r) => r.drift * 100);

describe("loadRebalancer", () => {
  test("reads the illustrative account, the targets and every ticker's closes", () => {
    expect(data.errors).toEqual([]);
    expect(data.account.name).toBe("Illustrative account (synthetic)");
    expect(data.account.note).toMatch(/^ILLUSTRATIVE ACCOUNT, NOT REAL/);
    expect(data.account.holdings.map((h) => [h.ticker, h.quantity])).toEqual([
      ["SPY", 152],
      ["XLK", 352],
      ["AAPL", 151],
      ["MSFT", 73],
      ["NVDA", 133],
    ]);
    expect(data.settings).toEqual({
      targets: { SPY: 0.4, XLK: 0.2, AAPL: 0.15, MSFT: 0.15, NVDA: 0.1 },
      band: { kind: "relative", value: 0.25 },
      cashBuffer: 0.01,
      minTrade: 500,
    });
    expect(Object.keys(data.closes).sort()).toEqual(["AAPL", "MSFT", "NVDA", "SPY", "XLK"]);
    for (const c of Object.values(data.closes)) expect(c).toHaveLength(289);
  });

  test("a failing service is reported per ticker, not thrown", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadRebalancer(failing);
    expect(d.errors).toEqual(["AAPL: down", "MSFT: down", "NVDA: down", "SPY: down", "XLK: down"]);
  });

  test("the as-of picker: 15 month-ends from 31 Oct 2025, plus 4 Dec 2026", () => {
    const dates = monthEnds(Object.values(data.closes).flatMap((c) => c.map((x) => x.date)));
    expect([dates.length, dates[0], dates[1], dates[dates.length - 1]]).toEqual([15, "2026-12-04", "2026-11-30", "2025-10-31"]);
  });
});

describe("the default view: 4 Dec 2026, ±25% of target, 1% buffer, $500 minimum", () => {
  test("drift: AAPL +3.37 pts, MSFT −3.39, NVDA −3.46 (−35% of target, the only breach)", () => {
    const { before } = run("2026-12-04", {}, "full");
    expect(before.total).toBeCloseTo(286706.060859, 5);
    pts(before).forEach((d, i) => expect(d).toBeCloseTo([-1.000131, -0.056741, 3.365998, -3.392272, -3.460747][i], 6));
    expect(before.rows.filter((r) => r.breach).map((r) => r.ticker)).toEqual(["NVDA"]);
    expect(needsRebalance(before)).toBe(true);
  });

  test("full: buy 3 SPY, sell 28 AAPL, buy 21 MSFT, buy 71 NVDA; 1 XLK is under the minimum", () => {
    const { proposal } = run("2026-12-04", {}, "full");
    expect(brief(proposal.trades)).toEqual(["BUY 3 SPY", "SELL 28 AAPL", "BUY 21 MSFT", "BUY 71 NVDA"]);
    expect(brief(proposal.skipped)).toEqual(["BUY 1 XLK"]);
    expect(proposal.after.cash).toBeCloseTo(4089.289951, 5);
    proposal.after.rows.forEach((r, i) => expect(r.weight * 100).toBeCloseTo([39.361708, 19.743259, 14.838197, 14.753786, 9.87675][i], 5));
    expect(needsRebalance(proposal.after)).toBe(false);
  });

  test("cash-flow only: buy 2 SPY, 13 MSFT, 41 NVDA from the spare cash; nothing sold", () => {
    const { proposal } = run("2026-12-04", {}, "cashflow");
    expect(brief(proposal.trades)).toEqual(["BUY 2 SPY", "BUY 13 MSFT", "BUY 41 NVDA"]);
    expect(proposal.after.cash).toBeCloseTo(2897.310048, 5);
    expect(proposal.after.cash).toBeGreaterThanOrEqual(0.01 * 286706.060859);
    expect(proposal.after.rows.find((r) => r.ticker === "AAPL")!.weight * 100).toBeCloseTo(18.215998, 5);
  });

  test("an absolute ±5 pts band: nothing is outside it", () => {
    const { before } = run("2026-12-04", { band: { kind: "absolute", value: 0.05 } }, "full");
    expect(needsRebalance(before)).toBe(false);
  });
});

describe("other settings, checked against Python", () => {
  test("no buffer, no minimum: five trades, every weight within one share of target", () => {
    const { proposal } = run("2026-12-04", { cashBuffer: 0, minTrade: 0 }, "full");
    expect(brief(proposal.trades)).toEqual(["BUY 5 SPY", "BUY 4 XLK", "SELL 27 AAPL", "BUY 22 MSFT", "BUY 73 NVDA"]);
    expect(proposal.after.cash).toBeCloseTo(916.399934, 5);
    for (const r of proposal.after.rows) expect(Math.abs(r.value - r.target * proposal.after.total)).toBeLessThan(r.price);
  });

  test("30 Jun 2026, ±3 pts, 2% buffer, $1,000 minimum: XLK and MSFT breach", () => {
    const { before, proposal } = run("2026-06-30", { band: { kind: "absolute", value: 0.03 }, cashBuffer: 0.02, minTrade: 1000 }, "full");
    expect(before.total).toBeCloseTo(293524.652367, 5);
    expect(before.rows.filter((r) => r.breach).map((r) => r.ticker)).toEqual(["XLK", "MSFT"]);
    expect(brief(proposal.trades)).toEqual(["BUY 2 SPY", "SELL 50 XLK", "BUY 42 MSFT", "BUY 10 NVDA"]);
    expect(proposal.after.cash).toBeCloseTo(6283.670602, 5);
  });

  test("every month-end, both modes: value is conserved, cash never below the buffer, no sells in cash-flow mode", () => {
    for (const date of monthEnds(Object.values(data.closes).flatMap((c) => c.map((x) => x.date)))) {
      for (const mode of ["full", "cashflow"] as const) {
        const { before, proposal } = run(date, {}, mode);
        expect(proposal.after.total).toBeCloseTo(before.total, 6);
        expect(proposal.after.cash).toBeGreaterThanOrEqual(0.01 * before.total - 1e-6);
        if (mode === "cashflow") expect(proposal.trades.every((t) => t.side === "BUY")).toBe(true);
      }
    }
  });
});
