/**
 * The starter logic on small cases worked by hand.
 *
 * Four days: 100, 102, 51, 52. A $2 dividend goes ex on day 2 and a 2-for-1
 * split on day 3.
 *   dividend factor = 1 − 2/100 = 0.98 (previous close 100)
 *   split factor    = 1/2 (previous close 102 does not matter)
 *   cumulative: day 1 = 0.98 × 0.5 = 0.49; day 2 = 0.5; days 3-4 = 1
 *   adjusted: 49, 51, 51, 52
 *   total return: day 2 (102 + 2)/100 = 1.04; day 3 (51 × 2)/102 = 1;
 *   day 4 52/51 → 100, 104, 104, 106.0392…
 */
import { describe as group, expect, test } from "vitest";
import {
  adjustSeries,
  describe,
  entitlements,
  eventFactor,
  factorTable,
  previousClose,
  splitLabel,
  totalReturnIndex,
} from "$lib/ca/actions";
import type { Action, Bar } from "$lib/ca/types";
import { factor, pct, usd } from "$lib/ca/format";

const bars: Bar[] = [
  { date: "2025-01-06", close: 100, volume: 1000 },
  { date: "2025-01-07", close: 102, volume: 1000 },
  { date: "2025-01-08", close: 51, volume: 2200 },
  { date: "2025-01-09", close: 52, volume: 2000 },
];
const div: Action = { kind: "cash", exDate: "2025-01-07", recordDate: "2025-01-08", payDate: "2025-01-20", amount: 2 };
const split: Action = { kind: "split", exDate: "2025-01-08", ratio: 2 };
const actions = [split, div]; // out of order on purpose

group("eventFactor", () => {
  test("cash dividend: 1 − D / previous close", () => {
    expect(eventFactor(div, 100)).toEqual({ priceFactor: 0.98, volumeFactor: 1 });
  });
  test("special dividend: same formula, $5 on $40 → 0.875", () => {
    expect(eventFactor({ ...div, kind: "special", amount: 5 }, 40).priceFactor).toBeCloseTo(0.875, 12);
  });
  test("3-for-1 split: price ÷ 3, volume × 3", () => {
    const f = eventFactor({ kind: "split", exDate: "x", ratio: 3 }, 90);
    expect(f.priceFactor).toBeCloseTo(1 / 3, 12);
    expect(f.volumeFactor).toBe(3);
  });
  test("1-for-4 reverse split: price × 4, volume ÷ 4", () => {
    expect(eventFactor({ kind: "split", exDate: "x", ratio: 0.25 }, 20)).toEqual({ priceFactor: 4, volumeFactor: 0.25 });
  });
  test("spin-off: 1 − k·S / C; 0.2 × $18 on $27.62 → 0.869660", () => {
    const s: Action = { kind: "spinoff", exDate: "x", payDate: "x", ratio: 0.2, spinTicker: "SPNC", spinPrice: 18 };
    expect(eventFactor(s, 27.62).priceFactor).toBeCloseTo(1 - 3.6 / 27.62, 12);
    expect(eventFactor(s, 27.62).priceFactor).toBeCloseTo(0.869659666908, 12);
  });
  test("rejects nonsense: a dividend at or above the price, a zero ratio, no previous close", () => {
    expect(() => eventFactor({ ...div, amount: 100 }, 100)).toThrow();
    expect(() => eventFactor({ kind: "split", exDate: "x", ratio: 0 }, 10)).toThrow();
    expect(() => eventFactor(div, 0)).toThrow();
  });
});

group("previousClose", () => {
  test("the last close before the date, even across a gap", () => {
    expect(previousClose(bars, "2025-01-07")).toBe(100);
    expect(previousClose(bars, "2025-01-11")).toBe(52);
    expect(() => previousClose(bars, "2025-01-06")).toThrow("no close before 2025-01-06");
  });
});

group("factorTable and adjustSeries", () => {
  test("factors oldest first, cumulative back from the latest", () => {
    const t = factorTable(bars, actions);
    expect(t.map((r) => [r.exDate, r.prevClose, r.priceFactor, r.volumeFactor])).toEqual([
      ["2025-01-07", 100, 0.98, 1],
      ["2025-01-08", 102, 0.5, 2],
    ]);
    expect(t[0].cumulative).toBeCloseTo(0.49, 12);
    expect(t[1].cumulative).toBe(0.5);
    expect([t[0].cumulativeVolume, t[1].cumulativeVolume]).toEqual([2, 2]);
  });
  test("adjusted closes 49, 51, 51, 52: no jump at either ex-date", () => {
    const a = adjustSeries(bars, actions);
    expect(a.map((b) => b.factor)).toEqual([expect.closeTo(0.49, 12), 0.5, 1, 1]);
    expect(a.map((b) => b.adjClose)).toEqual([expect.closeTo(49, 10), 51, 51, 52]);
  });
  test("adjusted volumes: × 2 before the split", () => {
    expect(adjustSeries(bars, actions).map((b) => b.adjVolume)).toEqual([2000, 2000, 2200, 2000]);
  });
  test("the latest bar is never adjusted; no actions → factor 1", () => {
    expect(adjustSeries(bars, []).every((b) => b.factor === 1 && b.adjClose === b.close)).toBe(true);
  });
  test("two actions on one ex-date multiply", () => {
    const same: Action[] = [div, { kind: "split", exDate: "2025-01-07", ratio: 2 }];
    expect(factorTable(bars, same)[0].cumulative).toBeCloseTo(0.98 * 0.5, 12);
  });
});

group("totalReturnIndex", () => {
  test("100, 104, 104, 106.04: dividend reinvested, split neutral", () => {
    const tr = totalReturnIndex(bars, actions);
    expect(tr.map((p) => p.value)).toEqual([100, 104, 104, expect.closeTo((104 * 52) / 51, 10)]);
  });
  test("differs from the adjusted-close return only on dividend days", () => {
    // Adjusted: day 2 return 51/49 = 1.040816 vs total return 1.04.
    const a = adjustSeries(bars, actions);
    const tr = totalReturnIndex(bars, actions);
    expect(a[1].adjClose / a[0].adjClose).toBeCloseTo(102 / 98, 12);
    expect(tr[1].value / tr[0].value).toBeCloseTo(1.04, 12);
    expect(a[3].adjClose / a[2].adjClose).toBeCloseTo(tr[3].value / tr[2].value, 12);
  });
});

group("entitlements", () => {
  test("dividend fixed on the ex-date, cash on the pay date; split on the ex-date", () => {
    const e = entitlements(bars, actions, { shares: 75, from: "2025-01-06" });
    expect(e.map((x) => [x.date, x.event, x.kind, x.sharesBefore, x.sharesAfter, x.cash])).toEqual([
      ["2025-01-07", "ex", "cash", 75, 75, 0],
      ["2025-01-08", "ex", "split", 75, 150, 0],
      ["2025-01-20", "pay", "cash", 75, 75, 150],
    ]);
  });
  test("a reverse split pays the fraction as cash in lieu at the ex-date close", () => {
    // 250 shares, 1-for-4 → 62.5 → 62 shares + 0.5 × $51 = $25.50.
    const e = entitlements(bars, [{ kind: "split", exDate: "2025-01-08", ratio: 0.25 }], { shares: 250, from: "2025-01-06" });
    expect(e).toHaveLength(1);
    expect([e[0].sharesAfter, e[0].cash]).toEqual([62, 25.5]);
  });
  test("a spin-off: whole new shares on the pay date, the fraction in cash", () => {
    const s: Action = { kind: "spinoff", exDate: "2025-01-08", payDate: "2025-01-09", ratio: 1 / 3, spinTicker: "NEW", spinPrice: 9 };
    const e = entitlements(bars, [s], { shares: 100, from: "2025-01-06" });
    expect(e.map((x) => [x.event, x.spinShares, x.cash])).toEqual([
      ["ex", 0, 0],
      ["pay", 33, 3],
    ]);
    expect(e[1].spinTicker).toBe("NEW");
  });
  test("actions on or before the purchase date are ignored", () => {
    expect(entitlements(bars, actions, { shares: 10, from: "2025-01-08" })).toEqual([]);
  });
});

group("labels and format", () => {
  test("describe and splitLabel", () => {
    expect([splitLabel(3), splitLabel(0.25), splitLabel(1.5)]).toEqual(["3-for-1", "1-for-4", "1.5-for-1"]);
    expect(describe(split)).toBe("2-for-1 split");
    expect(describe({ kind: "split", exDate: "x", ratio: 0.25 })).toBe("1-for-4 reverse split");
    expect(describe(div)).toBe("Cash dividend $2.00");
    expect(describe({ kind: "spinoff", exDate: "x", payDate: "x", ratio: 0.2, spinTicker: "SPNC", spinPrice: 18 })).toBe(
      "Spin-off: 0.2 SPNC per share at $18.00"
    );
  });
  test("usd, pct, factor", () => {
    expect([usd(2445.58), usd(-3), pct(-0.075355), factor(1 / 3)]).toEqual(["$2,445.58", "−$3.00", "−7.54%", "0.333333"]);
  });
});
