/**
 * The page's load over data/series.json (SYNTHETIC). Expected figures come
 * from an independent plain-Python computation with exact fractions
 * (scripts/check_factors.py; README, Verification). Also checks that
 * data/ is exactly what scripts/generate.ts produces.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { generate, serialise, SERIES_FILE } from "../../../scripts/generate";
import { loadCa, readSeries } from "$lib/server/ca";
import { priceSpec, rebased } from "$lib/ca/charts";

const data = loadCa();

describe("data/series.json", () => {
  test("is exactly what scripts/generate.ts writes, and says SYNTHETIC", () => {
    expect(readFileSync(SERIES_FILE, "utf8")).toBe(serialise(generate()));
    expect(readSeries().security.note).toMatch(/^SYNTHETIC/);
  });

  test("522 weekdays, 2 Jan 2024 → 31 Dec 2025; 12 actions of every kind", () => {
    expect([data.bars.length, data.summary.first, data.summary.last]).toEqual([522, "2024-01-02", "2025-12-31"]);
    expect(new Set(data.actions.map((a) => a.kind))).toEqual(new Set(["cash", "special", "split", "spinoff"]));
    expect(data.actions).toHaveLength(12);
  });
});

describe("factor table (checked in Python with exact fractions)", () => {
  const row = (ex: string) => data.factors.find((r) => r.exDate === ex)!;
  test("3-for-1 split, 1-for-4 reverse split", () => {
    expect(row("2024-07-15").priceFactor).toBeCloseTo(1 / 3, 12);
    expect(row("2025-09-02")).toMatchObject({ priceFactor: 4, volumeFactor: 0.25, prevClose: 22.82 });
  });
  test("dividends: 1 − D / previous close", () => {
    expect(row("2024-03-14")).toMatchObject({ prevClose: 92.5, priceFactor: expect.closeTo(0.995135135135, 12) });
    expect(row("2024-12-20")).toMatchObject({ kind: "special", prevClose: 29.58, priceFactor: expect.closeTo(0.932386747803, 12) });
    expect(row("2025-12-11").priceFactor).toBeCloseTo(0.995537374489, 12);
  });
  test("spin-off: 1 − 0.2 × 18 / 27.62", () => {
    expect(row("2025-05-01").priceFactor).toBeCloseTo(0.869659666908, 12);
  });
  test("cumulative factors", () => {
    expect(row("2024-03-14").cumulative).toBeCloseTo(1.037244937797, 11);
    expect(row("2024-07-15").cumulative).toBeCloseTo(1.047238954845, 11);
    expect(row("2024-09-12").cumulative).toBeCloseTo(3.141716864536, 11);
    expect(row("2025-09-11").cumulative).toBeCloseTo(0.988966170697, 11);
  });
});

describe("adjusted series and returns", () => {
  test("first adjusted close 124.469: the reverse split lifts old prices more than splits and dividends lower them", () => {
    expect(data.bars[0].adjClose).toBeCloseTo(124.4693925356, 9);
    expect(data.bars[data.bars.length - 1].factor).toBe(1);
  });
  test("no adjusted jump bigger than a normal day at any ex-date", () => {
    for (const a of data.actions) {
      const i = data.bars.findIndex((b) => b.date === a.exDate);
      const r = data.bars[i].adjClose / data.bars[i - 1].adjClose;
      expect(Math.abs(Math.log(r)), a.exDate).toBeLessThan(0.06);
    }
  });
  test("adjusted volume: × 3 then ÷ 4 = × 0.75 before the first split, × 0.25 between them", () => {
    expect(data.bars[0].volumeFactor).toBeCloseTo(0.75, 12);
    expect(data.bars.find((b) => b.date === "2025-01-02")!.volumeFactor).toBe(0.25);
  });
  test("price −4.09 %, adjusted −7.54 %, total return −7.55 %", () => {
    expect(data.summary.priceReturn).toBeCloseTo(-0.0409166667, 9);
    expect(data.summary.adjustedReturn).toBeCloseTo(-0.0753550117, 9);
    expect(data.summary.totalReturn).toBeCloseTo(0.924461610797 - 1, 9);
  });
});

describe("the 250-share holding", () => {
  test("750 after the split, 150 SPNC, 187 + cash in lieu after the reverse split", () => {
    const split = data.entitlements.find((e) => e.date === "2024-07-15")!;
    expect([split.sharesBefore, split.sharesAfter]).toEqual([250, 750]);
    const spin = data.entitlements.find((e) => e.kind === "spinoff" && e.event === "pay")!;
    expect([spin.spinShares, spin.cash, spin.spinTicker]).toEqual([150, 0, "SPNC"]);
    const rev = data.entitlements.find((e) => e.date === "2025-09-02")!;
    expect([rev.sharesBefore, rev.sharesAfter, rev.cash]).toEqual([750, 187, 46.18]);
  });
  test("cash: $225 + $1,950 + $224.40 dividends + $46.18 in lieu = $2,445.58", () => {
    expect(data.summary.cashReceived).toBeCloseTo(2445.58, 9);
    expect([data.summary.finalShares, data.summary.spinShares]).toEqual([187, 150]);
  });
  test("the special dividend goes ex in 2024 and pays in 2025", () => {
    const s = data.entitlements.filter((e) => e.kind === "special");
    expect(s.map((e) => [e.date, e.event, e.cash])).toEqual([
      ["2024-12-20", "ex", 0],
      ["2025-01-10", "pay", 1500],
    ]);
  });
});

describe("price chart spec", () => {
  test("raw, adjusted, rebased total return and the ex-date markers", () => {
    const spec = priceSpec(data.bars, data.totalReturn, data.actions);
    expect(spec.data.map((d) => d.name)).toEqual(["Raw close", "Adjusted close", "Total return (rebased)", "Ex-dates"]);
    expect((spec.data[3].x as string[]).length).toBe(12);
    const tr = rebased(data.totalReturn, data.bars[0].adjClose);
    expect(tr[0]).toBeCloseTo(data.bars[0].adjClose, 12);
    expect(tr[tr.length - 1]).toBeCloseTo(data.bars[0].adjClose * 0.924461610797, 8);
  });
});
