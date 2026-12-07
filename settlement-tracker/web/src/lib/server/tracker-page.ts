/**
 * The page's server load, without SvelteKit: reads data/trades.json (the
 * synthetic trades and the as-of date) and data/penalty-rates.json (the
 * illustrative rates) on every request, so an edit shows on reload, and
 * runs the tracker functions over them. The route's +page.server.ts only
 * calls this, so tests call it directly. No network, no gRPC.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  agingTable,
  summarize,
  todaysSettlements,
  trackRows,
  type AgingLine,
  type PenaltyRates,
  type Summary,
  type Trade,
  type TradeRow,
} from "../settlement/tracker";

export const DATA_DIR = process.env.TRACKER_DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../../../../data");

export interface TrackerPageData {
  asOf: string;
  rates: PenaltyRates;
  summary: Summary;
  aging: AgingLine[];
  today: TradeRow[];
  rows: TradeRow[];
  counterparties: string[];
}

export function loadTrackerPage(dir = DATA_DIR): TrackerPageData {
  const file = JSON.parse(readFileSync(join(dir, "trades.json"), "utf8")) as { asOf: string; trades: Trade[] };
  const rates = (JSON.parse(readFileSync(join(dir, "penalty-rates.json"), "utf8")) as { bpPerDay: PenaltyRates }).bpPerDay;
  const rows = trackRows(file.trades, file.asOf, rates);
  return {
    asOf: file.asOf,
    rates,
    summary: summarize(rows, file.asOf),
    aging: agingTable(rows),
    today: todaysSettlements(rows, file.asOf),
    rows,
    counterparties: [...new Set(rows.map((r) => r.counterparty))].sort(),
  };
}
