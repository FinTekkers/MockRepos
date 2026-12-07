import { DateTime } from "luxon";
import { loadSamples } from "../src/samples.js";
import { parseTrade, type RepoTrade } from "../src/trade.js";

export const samples = loadSamples();
export const sample = (id: string) => {
  const s = samples.find((x) => x.trade.id === id);
  if (!s) throw new Error(`no sample ${id}`);
  return s;
};
export const d = (s: string) => DateTime.fromISO(s, { zone: "utc" });

/** The 10-year term repo's terms, for variations. */
export const TERM = {
  direction: "repo",
  collateral: { cusip: "91282CPZ8", kind: "note", coupon: "4.125", maturityDate: "2036-02-15", face: "25000000" },
  cleanPrice: "93.15625",
  startDate: "2026-11-18",
  endDate: "2026-12-02",
  repoRate: "0.0392",
  haircut: "0.02",
};
export const trade = (over: Record<string, unknown> = {}): RepoTrade => parseTrade({ ...TERM, ...over });
