// data/: the trades are what scripts/generate.ts produces (byte for byte),
// labelled synthetic; the rates are labelled illustrative.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { tradesFile, UNIVERSE } from "../scripts/generate";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

describe("data/", () => {
  test("trades.json is exactly what the generator writes", () => {
    expect(readFileSync(join(DATA, "trades.json"), "utf8")).toBe(tradesFile());
  });

  test("trades.json says it is synthetic; ids are unique and every trade is in the universe", () => {
    const file = JSON.parse(readFileSync(join(DATA, "trades.json"), "utf8"));
    expect(file.about).toMatch(/^SYNTHETIC/);
    const ids = file.trades.map((t: { id: string }) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const known = new Set(UNIVERSE.map((u) => u.identifier));
    expect(file.trades.every((t: { identifier: string }) => known.has(t.identifier))).toBe(true);
  });

  test("penalty-rates.json says it is illustrative", () => {
    const rates = JSON.parse(readFileSync(join(DATA, "penalty-rates.json"), "utf8"));
    expect(rates.about).toMatch(/^ILLUSTRATIVE/);
    expect(Object.keys(rates.bpPerDay).sort()).toEqual(["CORP_BOND", "EQUITY", "GOVT_BOND"]);
  });
});
