// The sample trades in data/trades.json (illustrative trades on recorded
// collateral prices), validated through parseTrade, the same path the POST
// bodies take. Each sample's `example` holds the closeDate (open repos) and
// the mark-to-market inputs GET /samples evaluates.
// Extend here: load trades from a database or a booking system.
import { readFileSync } from "node:fs";
import type { DateTime } from "luxon";
import { parseDate } from "./dates.js";
import { RepoError } from "./errors.js";
import { Dec } from "./money.js";
import { decimal, parseTrade, type RepoTrade } from "./trade.js";

export const DEFAULT_TRADES_FILE = new URL("../data/trades.json", import.meta.url);

export interface MtmInputs {
  valuationDate: DateTime;
  /** Clean price per 100 on the valuation date. */
  valuationPrice: Dec;
  minimumTransfer: Dec;
}

export interface Sample {
  trade: RepoTrade;
  closeDate?: DateTime;
  mtm: MtmInputs;
}

/** valuationDate, valuationPrice and optional minimumTransfer from a body or a sample's example.mtm. */
export function parseMtmInputs(raw: Record<string, unknown>): MtmInputs {
  const mta = raw.minimumTransfer;
  return {
    valuationDate: parseDate(raw.valuationDate, "valuationDate"),
    valuationPrice: decimal(raw, "valuationPrice", { positive: true, max: 1000 }),
    minimumTransfer: mta === undefined || mta === null || mta === "" ? new Dec(0) : decimal(raw, "minimumTransfer", { min: 0 }),
  };
}

export function loadSamples(file: string | URL = DEFAULT_TRADES_FILE): Sample[] {
  const doc = JSON.parse(readFileSync(file, "utf8")) as { trades?: unknown };
  if (!Array.isArray(doc.trades)) throw new Error(`${file}: expected { "trades": [...] }`);
  const seen = new Set<string>();
  return doc.trades.map((raw: any, i) => {
    try {
      const trade = parseTrade(raw, ""); // "" fails the id check: every sample needs an id
      if (seen.has(trade.id)) throw new Error(`duplicate trade id ${trade.id}`);
      seen.add(trade.id);
      const ex = raw.example ?? {};
      return {
        trade,
        closeDate: ex.closeDate ? parseDate(ex.closeDate, "example.closeDate") : undefined,
        mtm: parseMtmInputs(ex.mtm ?? {}),
      };
    } catch (e) {
      if (e instanceof RepoError || e instanceof Error) throw new Error(`${file}: trades[${i}]: ${e.message}`);
      throw e;
    }
  });
}
