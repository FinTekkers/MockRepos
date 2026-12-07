/**
 * The page's server load: the illustrative account (data/account.json), its
 * targets and settings (data/targets.json), and every recorded close for
 * the tickers, read over gRPC from the mock (Security.Search by
 * EXCH_TICKER, then Price.Search by SECURITY_ID, through closes.ts). Drift
 * and trades are computed from these in $lib/rebal/rebalance.ts, in the
 * browser and in the tests alike.
 *
 * A ticker that fails to load is reported in `errors` rather than failing
 * the whole page.
 *
 * Extend here: accounts from Position.Search instead of a JSON file (see
 * soma/), or several accounts with one target model.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import { parseAccount, parseSettings } from "../rebal/inputs";
import { tickersOf } from "../rebal/rebalance";
import type { Close, RebalPageData } from "../rebal/types";

export type { RebalPageData } from "../rebal/types";

/** The recorded tickers (data/prices/), in recording order. */
export const TICKERS = ["AAPL", "MSFT", "NVDA", "XLK", "SPY"] as const;

const DATA_DIR =
  process.env.MOCK_DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data");

export function readJson(name: string, dir = DATA_DIR): unknown {
  return JSON.parse(readFileSync(join(dir, name), "utf8"));
}

export async function loadRebalancer(searches: Searches = defaultSearches(), dir = DATA_DIR): Promise<RebalPageData> {
  const account = parseAccount(readJson("account.json", dir));
  const settings = parseSettings(readJson("targets.json", dir));
  const closes: Record<string, Close[]> = {};
  const errors: string[] = [];
  await Promise.all(
    tickersOf(account.holdings, settings.targets).map(async (ticker) => {
      try {
        closes[ticker] = await fetchClosesByIdentifier(ticker, IdentifierTypeProto.EXCH_TICKER, searches);
        if (!closes[ticker].length) errors.push(`${ticker}: no closes found`);
      } catch (e) {
        errors.push(`${ticker}: ${e instanceof Error ? e.message : String(e)}`);
      }
    })
  );
  return { account, settings, closes, errors: errors.sort() };
}
