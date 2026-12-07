// The local / FX / cross split, on small hand-made inputs.
import { describe, expect, test } from "vitest";
import { addSplits, attribute, localPriceOn, split } from "$lib/reval/attribution";
import type { Book, LocalPrices, PairHistory } from "$lib/reval/types";

const pairs: PairHistory[] = [
  { pair: "EUR/USD", base: "EUR", quote: "USD", closes: [{ date: "2026-01-02", close: 1.1 }, { date: "2026-02-02", close: 1.2 }] },
  { pair: "USD/JPY", base: "USD", quote: "JPY", closes: [{ date: "2026-01-02", close: 150 }, { date: "2026-02-02", close: 160 }] },
];
const book: Book = {
  illustrative: true,
  note: "test",
  baseCurrency: "USD",
  positions: [
    { id: "USD-CASH", name: "USD cash", currency: "USD", kind: "cash", quantity: 1000 },
    { id: "US-EQ", name: "US eq", currency: "USD", kind: "security", quantity: 10 },
    { id: "EUR-CASH", name: "EUR cash", currency: "EUR", kind: "cash", quantity: 1000 },
    { id: "EUR-EQ", name: "EUR eq", currency: "EUR", kind: "security", quantity: 10 },
    { id: "JPY-EQ", name: "JPY eq", currency: "JPY", kind: "security", quantity: 100 },
  ],
};
const prices: LocalPrices = {
  illustrative: true,
  note: "test",
  seed: 1,
  dates: ["2026-01-02", "2026-02-02"],
  prices: { "US-EQ": [100, 110], "EUR-EQ": [50, 60], "JPY-EQ": [3000, 3300] },
};

describe("split", () => {
  test("hand example: L 500 → 600 EUR, X 1.1 → 1.2", () => {
    const s = split(500, 1.1, 600, 1.2);
    // local = 100 × 1.1 = 110; FX = 500 × 0.1 = 50; cross = 100 × 0.1 = 10; total 720 − 550 = 170.
    expect(s.mv0).toBeCloseTo(550, 10);
    expect(s.mv1).toBeCloseTo(720, 10);
    expect(s.local).toBeCloseTo(110, 10);
    expect(s.fx).toBeCloseTo(50, 10);
    expect(s.cross).toBeCloseTo(10, 10);
    expect(s.total).toBeCloseTo(170, 10);
  });
  test("the three parts always sum to the total", () => {
    for (const [L0, X0, L1, X1] of [
      [1e6, 0.0066, 1.3e6, 0.0063],
      [-5e4, 1.3, -4e4, 1.25],
      [0, 1, 10, 2],
      [7, 0.7, 3, 0.9],
    ]) {
      const s = split(L0, X0, L1, X1);
      expect(s.local + s.fx + s.cross).toBeCloseTo(s.total, 6);
    }
  });
  test("cash (L constant) is all FX; USD (X = 1) is all local", () => {
    expect(split(1000, 1.1, 1000, 1.2)).toMatchObject({ local: 0, cross: 0 });
    expect(split(1000, 1, 1100, 1)).toMatchObject({ fx: 0, cross: 0, local: 100 });
  });
  test("addSplits adds field by field", () => {
    expect(addSplits(split(1, 1, 2, 2), split(1, 1, 2, 2))).toEqual({ mv0: 2, mv1: 8, local: 2, fx: 2, cross: 2, total: 6 });
  });
});

describe("localPriceOn", () => {
  test("cash is 1; a security uses the price on or before the date", () => {
    expect(localPriceOn(book.positions[0], prices, "2026-01-15")).toEqual({ price: 1, date: "2026-01-15" });
    expect(localPriceOn(book.positions[1], prices, "2026-01-15")).toEqual({ price: 100, date: "2026-01-02" });
    expect(localPriceOn(book.positions[1], prices, "2026-01-01")).toBeNull();
    expect(localPriceOn({ ...book.positions[1], id: "NOPE" }, prices, "2026-02-02")).toBeNull();
  });
});

describe("attribute", () => {
  const a = attribute(book, prices, pairs, "2026-01-02", "2026-02-02");

  test("JPY equity: inverted quote handled (hand computation)", () => {
    const j = a.positions.find((p) => p.position.id === "JPY-EQ")!;
    // L 300,000 → 330,000 JPY; X 1/150 → 1/160.
    // MV 2,000.00 → 2,062.50 USD; local 30,000/150 = 200; FX 300,000 × (1/160 − 1/150) = −125;
    // cross 30,000 × (1/160 − 1/150) = −12.5; total 62.5.
    expect(j.mv0).toBeCloseTo(2000, 9);
    expect(j.mv1).toBeCloseTo(2062.5, 9);
    expect(j.local).toBeCloseTo(200, 9);
    expect(j.fx).toBeCloseTo(-125, 9);
    expect(j.cross).toBeCloseTo(-12.5, 9);
    expect(j.total).toBeCloseTo(62.5, 9);
  });

  test("by currency sums its positions, in CURRENCIES order", () => {
    expect(a.byCurrency.map((c) => c.currency)).toEqual(["USD", "EUR", "JPY"]);
    const eur = a.byCurrency.find((c) => c.currency === "EUR")!;
    // cash: FX 1000 × 0.1 = 100. equity: L 500 → 600: local 110, FX 50, cross 10.
    expect(eur.local).toBeCloseTo(110, 9);
    expect(eur.fx).toBeCloseTo(150, 9);
    expect(eur.cross).toBeCloseTo(10, 9);
    expect([eur.local0, eur.local1]).toEqual([1500, 1600]);
    expect(eur.fxChangePct).toBeCloseTo((1.2 / 1.1 - 1) * 100, 9);
    const jpy = a.byCurrency.find((c) => c.currency === "JPY")!;
    // The USD view of JPY fell: 150 → 160 JPY per USD is −6.25%.
    expect(jpy.fxChangePct).toBeCloseTo(-6.25, 9);
    const usd = a.byCurrency.find((c) => c.currency === "USD")!;
    expect(usd).toMatchObject({ fx: 0, cross: 0, local: 100 });
  });

  test("the total is the sum of currencies and equals MV1 − MV0", () => {
    const sum = a.byCurrency.reduce((s, c) => s + c.total, 0);
    expect(a.total.total).toBeCloseTo(sum, 9);
    expect(a.total.total).toBeCloseTo(a.total.mv1 - a.total.mv0, 9);
    expect(a.total.local + a.total.fx + a.total.cross).toBeCloseTo(a.total.total, 9);
  });

  test("same date twice: zero P&L", () => {
    const z = attribute(book, prices, pairs, "2026-02-02", "2026-02-02");
    expect(z.total).toMatchObject({ local: 0, fx: 0, cross: 0, total: 0 });
  });

  test("reversed dates give the reverse total", () => {
    const r = attribute(book, prices, pairs, "2026-02-02", "2026-01-02");
    expect(r.total.total).toBeCloseTo(-a.total.total, 9);
  });

  test("a date with no close uses the last one and says so", () => {
    const s = attribute(book, prices, pairs, "2026-01-02", "2026-02-10");
    expect(s.notes).toEqual([
      "EUR/USD: no close on 2026-02-10; using 2026-02-02.",
      "USD/JPY: no close on 2026-02-10; using 2026-02-02.",
    ]);
    expect(s.total.total).toBeCloseTo(a.total.total, 9);
  });

  test("a date before any data throws", () => {
    expect(() => attribute(book, prices, pairs, "2025-12-31", "2026-02-02")).toThrow(/No local price/);
  });
});
