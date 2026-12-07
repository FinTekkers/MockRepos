/**
 * The page's server load: reads data/series.json (SYNTHETIC: an invented
 * company, its invented actions and price series; scripts/generate.ts) and
 * runs the starter logic in $lib/ca/actions.ts over it. No gRPC: FinTekkers
 * has no corporate-actions data.
 *
 * Extend here: real actions and prices (e.g. from a vendor feed, or
 * Price.Search for the raw closes), several holdings, a date picker.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { adjustSeries, entitlements, factorTable, totalReturnIndex } from "../ca/actions";
import type { Action, Bar, CaPageData, Holding } from "../ca/types";

export type { CaPageData } from "../ca/types";

export const SERIES_FILE =
  process.env.SERIES_FILE ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data", "series.json");

/** The illustrative holding: 250 shares bought at the first close. */
export const HOLDING_SHARES = 250;

export interface SeriesFile {
  security: { ticker: string; name: string; note: string };
  actions: Action[];
  bars: Bar[];
}

export function readSeries(file = SERIES_FILE): SeriesFile {
  return JSON.parse(readFileSync(file, "utf8")) as SeriesFile;
}

export function loadCa(series: SeriesFile = readSeries()): CaPageData {
  const { bars, actions, security } = series;
  const adjusted = adjustSeries(bars, actions);
  const tr = totalReturnIndex(bars, actions);
  const holding: Holding = { shares: HOLDING_SHARES, from: bars[0].date };
  const ents = entitlements(bars, actions, holding);
  const first = adjusted[0];
  const last = adjusted[adjusted.length - 1];
  const finalShares = ents.length ? ents[ents.length - 1].sharesAfter : holding.shares;
  return {
    security,
    bars: adjusted,
    actions,
    factors: factorTable(bars, actions),
    totalReturn: tr,
    holding,
    entitlements: ents,
    summary: {
      first: first.date,
      last: last.date,
      priceReturn: last.close / first.close - 1,
      adjustedReturn: last.adjClose / first.adjClose - 1,
      totalReturn: tr[tr.length - 1].value / tr[0].value - 1,
      cashReceived: ents.reduce((s, e) => s + e.cash, 0),
      finalShares,
      spinShares: ents.reduce((s, e) => s + e.spinShares, 0),
    },
  };
}
