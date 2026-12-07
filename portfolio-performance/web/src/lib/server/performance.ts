/**
 * The page's server load: the synthetic portfolio (data/portfolio.json) and
 * every recorded close for its tickers and the benchmark, read over gRPC
 * from the mock (Security.Search by EXCH_TICKER, then Price.Search by
 * SECURITY_ID, through closes.ts). The returns are computed from these in
 * $lib/perf/performance.ts, in the browser and in the tests alike.
 *
 * A ticker that fails to load is reported in `errors` rather than failing
 * the whole page.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import { parsePortfolio } from "../perf/portfolio";
import type { Close, PerfPageData } from "../perf/types";

/** The tickers the synthetic portfolio may hold, and its benchmark. */
export const TICKERS = ["AAPL", "MSFT", "NVDA", "XLK"] as const;
export const BENCHMARK = "SPY";

const DATA_DIR =
  process.env.MOCK_DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data");

export function readPortfolioFile(dir = DATA_DIR): unknown {
  return JSON.parse(readFileSync(join(dir, "portfolio.json"), "utf8"));
}

export async function loadPerformance(searches: Searches = defaultSearches()): Promise<PerfPageData> {
  const portfolio = parsePortfolio(readPortfolioFile());
  const closes: Record<string, Close[]> = {};
  const errors: string[] = [];
  for (const ticker of [...portfolio.tickers, portfolio.benchmark]) {
    try {
      closes[ticker] = await fetchClosesByIdentifier(ticker, IdentifierTypeProto.EXCH_TICKER, searches);
      if (!closes[ticker].length) errors.push(`${ticker}: no closes found`);
    } catch (e) {
      errors.push(`${ticker}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { portfolio, closes, errors };
}
