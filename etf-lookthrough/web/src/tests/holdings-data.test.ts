/**
 * data/spy-holdings.json against SSGA's own arithmetic: a holding's weight
 * is its market value (shares × close) over the fund's net assets, so for
 * any two names w_a / w_b = (shares_a × close_a) / (shares_b × close_b)
 * using the closes of the holdings date. This ties the converted holdings
 * to the recorded FinTekkers closes independently of the look-through code.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readHoldings } from "$lib/server/holdings";

const DATA = join(__dirname, "..", "..", "..", "data");
const close = (t: string, date: string) => {
  for (const line of readFileSync(join(DATA, "prices", `${t}.jsonl`), "utf8").split("\n")) {
    if (line && JSON.parse(line).asOf.startsWith(date)) return Number(JSON.parse(line).price);
  }
  throw new Error(`${t} ${date}`);
};
const holdings = readHoldings();
const raw = JSON.parse(readFileSync(join(DATA, "spy-holdings.json"), "utf8"));

describe("data/spy-holdings.json", () => {
  for (const snap of holdings.snapshots) {
    test(`${snap.asOf}: weight ratios match shares × close ratios (AAPL, NVDA vs MSFT)`, () => {
      const at = (t: string) => snap.holdings.find((h) => h.ticker === t)!;
      const mv = (t: string) => at(t).shares * close(t, snap.asOf);
      for (const t of ["AAPL", "NVDA"]) {
        expect(at(t).weight / at("MSFT").weight).toBeCloseTo(mv(t) / mv("MSFT"), 4);
      }
    });
  }

  test("well formed: unique tickers, weights sum to ~99.9 %, sectors labelled illustrative", () => {
    for (const s of holdings.snapshots) {
      const tickers = s.holdings.map((h) => h.ticker);
      expect(new Set(tickers).size).toBe(tickers.length);
      expect(s.holdings.reduce((a, h) => a + h.weight, 0)).toBeGreaterThan(0.998);
      expect(s.holdings.reduce((a, h) => a + h.weight, 0)).toBeLessThan(1);
    }
    expect(raw.sectorNote).toMatch(/ILLUSTRATIVE/);
    const unclassified = Object.entries(raw.names as Record<string, { sector: string }>)
      .filter(([, n]) => n.sector === "Unclassified")
      .map(([t]) => t);
    expect(unclassified).toEqual(["2602335D", "VMRK", "VYLR"]);
  });
});
