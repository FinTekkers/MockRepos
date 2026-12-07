// The tracker's core functions (tracker.ts) on small hand-made trades.
// As-of Monday 7 Dec 2026; Thanksgiving (26 Nov) is the only holiday in
// range. Expected numbers are worked by hand in the comments.
import { describe, expect, test } from "vitest";
import {
  agingBucket,
  agingTable,
  expectedSettleDate,
  failDays,
  filterTrades,
  penaltyEstimate,
  settlementValue,
  statusOf,
  summarize,
  todaysSettlements,
  trackRows,
  type Trade,
} from "$lib/settlement/tracker";

const AS_OF = "2026-12-07";
const RATES = { GOVT_BOND: 0.1, CORP_BOND: 0.2, EQUITY: 1 };

let n = 0;
const t = (over: Partial<Trade>): Trade => ({
  id: `T${++n}`,
  tradeDate: "2026-12-04",
  side: "BUY",
  identifier: "SPY",
  description: "SPDR S&P 500 ETF Trust",
  assetClass: "EQUITY",
  quantity: 1000,
  price: 700,
  counterparty: "CP-ALPHA",
  matched: true,
  settledOn: null,
  ...over,
});

describe("expected settle date", () => {
  test("T+1 regular way, over weekends and Thanksgiving", () => {
    expect(expectedSettleDate(t({ tradeDate: "2026-12-04" }))).toBe("2026-12-07"); // Fri → Mon
    expect(expectedSettleDate(t({ tradeDate: "2026-11-25", assetClass: "GOVT_BOND" }))).toBe("2026-11-27");
  });

  test("a T+2 trade uses its own cycle", () => {
    expect(expectedSettleDate(t({ tradeDate: "2026-11-25", settlementCycle: 2 }))).toBe("2026-11-30");
  });
});

describe("statusOf", () => {
  test("settled on or before the as-of date: SETTLED", () => {
    expect(statusOf(t({ tradeDate: "2026-12-01", settledOn: "2026-12-02" }), AS_OF)).toBe("SETTLED");
    expect(statusOf(t({ settledOn: AS_OF }), AS_OF)).toBe("SETTLED");
  });

  test("open past the expected date: FAILED; due today is not failing yet", () => {
    expect(statusOf(t({ tradeDate: "2026-12-03" }), AS_OF)).toBe("FAILED"); // due Fri 4 Dec
    expect(statusOf(t({ tradeDate: "2026-12-04" }), AS_OF)).toBe("MATCHED"); // due today
  });

  test("open and not due: MATCHED or PENDING by confirmation", () => {
    expect(statusOf(t({ tradeDate: AS_OF, matched: true }), AS_OF)).toBe("MATCHED");
    expect(statusOf(t({ tradeDate: AS_OF, matched: false }), AS_OF)).toBe("PENDING");
  });

  test("a settle date after the as-of date is not yet known: still open", () => {
    expect(statusOf(t({ tradeDate: "2026-12-03", settledOn: "2026-12-08" }), AS_OF)).toBe("FAILED");
  });
});

describe("fail days and buckets", () => {
  test("open fails count business days after the expected date up to the as-of date", () => {
    expect(failDays(t({ tradeDate: "2026-12-03" }), AS_OF)).toBe(1); // due Fri 4, open Mon 7
    // Due Tue 24 Nov: 25, 27, 30 Nov, 1–4 Dec, 7 Dec = 8 (26 Nov is Thanksgiving).
    expect(failDays(t({ tradeDate: "2026-11-23" }), AS_OF)).toBe(8);
  });

  test("late settlements count to the settle date; on time is 0", () => {
    // Due Wed 25 Nov, settled Mon 30 Nov: 27, 30 Nov = 2.
    expect(failDays(t({ tradeDate: "2026-11-24", settledOn: "2026-11-30" }), AS_OF)).toBe(2);
    expect(failDays(t({ tradeDate: "2026-11-24", settledOn: "2026-11-25" }), AS_OF)).toBe(0);
    expect(failDays(t({ tradeDate: AS_OF }), AS_OF)).toBe(0);
  });

  test("buckets: 1, 2–5, 6–10, >10", () => {
    expect([0, 1, 2, 5, 6, 10, 11, 40].map(agingBucket)).toEqual([null, "1", "2–5", "2–5", "6–10", "6–10", ">10", ">10"]);
  });
});

describe("value and penalty", () => {
  test("bonds per 100 face, equities per share", () => {
    expect(settlementValue({ quantity: 2_000_000, price: 99.5, assetClass: "GOVT_BOND" })).toBe(1_990_000);
    expect(settlementValue({ quantity: 300, price: 345.87, assetClass: "EQUITY" })).toBeCloseTo(103_761, 6);
  });

  test("value × bp/day / 10,000 × days failed", () => {
    // 1,000 × 700 = 700,000 × 1 bp = 70 a day; due 24 Nov, 8 days → 560.
    expect(penaltyEstimate(t({ tradeDate: "2026-11-23" }), AS_OF, RATES)).toBeCloseTo(560, 9);
    // 5m face × 80 / 100 = 4,000,000 × 0.2 bp = 80 a day; 1 day → 80.
    const corp = t({ tradeDate: "2026-12-03", assetClass: "CORP_BOND", quantity: 5_000_000, price: 80 });
    expect(penaltyEstimate(corp, AS_OF, RATES)).toBeCloseTo(80, 9);
    expect(penaltyEstimate(t({ tradeDate: AS_OF }), AS_OF, RATES)).toBe(0);
  });
});

describe("summary, ageing, today and the filter", () => {
  const trades = [
    t({ id: "A", tradeDate: "2026-12-03" }), // FAILED 1 day, 700,000
    t({ id: "B", tradeDate: "2026-11-23", assetClass: "GOVT_BOND", quantity: 1_000_000, price: 100 }), // FAILED 8, 1,000,000
    t({ id: "C", tradeDate: "2026-11-02", counterparty: "CP-BRAVO" }), // FAILED >10
    t({ id: "D", tradeDate: "2026-12-04", settledOn: AS_OF, quantity: 100 }), // due today, SETTLED, 70,000
    t({ id: "E", tradeDate: "2026-12-04", matched: false, quantity: 200 }), // due today, PENDING, 140,000
    t({ id: "F", tradeDate: AS_OF, identifier: "AAPL", description: "Apple Inc.", quantity: 10 }), // upcoming, 7,000
    t({ id: "G", tradeDate: "2026-11-24", settledOn: "2026-11-30" }), // SETTLED late, 2 days
  ];
  const rows = trackRows(trades, AS_OF, RATES);

  test("tiles: due today, settled today, failing, upcoming and the two penalty totals", () => {
    const s = summarize(rows, AS_OF);
    expect(s.dueToday).toEqual({ count: 2, value: 210_000 });
    expect(s.settledToday).toEqual({ count: 1, value: 70_000 });
    expect(s.failing.count).toBe(3);
    expect(s.failing.value).toBe(2_400_000);
    expect(s.upcoming).toEqual({ count: 1, value: 7_000 });
    // C: due Tue 3 Nov. Weekdays 4 Nov to 7 Dec: 24, less Veterans Day (11 Nov) and Thanksgiving = 22.
    const cDays = rows.find((r) => r.id === "C")!.failDays;
    expect(cDays).toBe(22);
    // A 70 + B 1,000,000 × 0.1bp × 8 = 80 + C 70 × 22 = 1,540.
    expect(s.openPenalties).toBeCloseTo(70 + 80 + 1540, 9);
    expect(s.latePenalties).toBeCloseTo(140, 9); // G: 70 × 2
  });

  test("ageing lists every bucket", () => {
    expect(agingTable(rows).map((l) => [l.bucket, l.count, l.value])).toEqual([
      ["1", 1, 700_000],
      ["2–5", 0, 0],
      ["6–10", 1, 1_000_000],
      [">10", 1, 700_000],
    ]);
  });

  test("today's settlements: open first, then settled", () => {
    expect(todaysSettlements(rows, AS_OF).map((r) => [r.id, r.status])).toEqual([
      ["E", "PENDING"],
      ["D", "SETTLED"],
    ]);
  });

  test("filter by status, asset class, counterparty and text; newest settle date first", () => {
    expect(filterTrades(rows, { status: "FAILED" }).map((r) => r.id)).toEqual(["A", "B", "C"]);
    expect(filterTrades(rows, { assetClass: "GOVT_BOND" }).map((r) => r.id)).toEqual(["B"]);
    expect(filterTrades(rows, { counterparty: "CP-BRAVO" }).map((r) => r.id)).toEqual(["C"]);
    expect(filterTrades(rows, { query: "apple" }).map((r) => r.id)).toEqual(["F"]);
    expect(filterTrades(rows, { status: "ALL", assetClass: "ALL", counterparty: "ALL", query: "" })).toHaveLength(7);
  });
});
