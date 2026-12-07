// The illustrative book and its synthetic prices are labelled as such and
// reproducible from scripts/synthetic-prices.ts.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildLocalPrices, fxDates, mulberry32, render, DATA } from "../../../scripts/synthetic-prices";
import { readBook, readLocalPrices } from "$lib/server/reval";
import { CURRENCIES } from "$lib/reval/types";

describe("data/book.json and data/local-prices.json", () => {
  const book = readBook();
  const lp = readLocalPrices();

  test("both are labelled illustrative / synthetic", () => {
    expect(book.illustrative).toBe(true);
    expect(book.note).toMatch(/ILLUSTRATIVE BOOK, NOT A REAL PORTFOLIO/);
    expect(lp.illustrative).toBe(true);
    expect(lp.note).toMatch(/SYNTHETIC LOCAL PRICES, NOT MARKET DATA/);
  });

  test("the book holds every currency, cash and a security in each", () => {
    for (const c of CURRENCIES) {
      const kinds = book.positions.filter((p) => p.currency === c).map((p) => p.kind).sort();
      expect(kinds, c).toEqual(["cash", "security"]);
    }
    for (const p of book.positions.filter((x) => x.kind === "security")) {
      expect(lp.prices[p.id], p.id).toHaveLength(lp.dates.length);
    }
  });

  test("the shipped prices equal the generator's output on the FX dates", () => {
    expect(lp.dates).toEqual(fxDates());
    expect(readFileSync(join(DATA, "local-prices.json"), "utf8")).toBe(render(buildLocalPrices(fxDates())));
  });

  test("the PRNG is deterministic", () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});
