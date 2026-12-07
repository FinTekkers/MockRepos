/**
 * The page's server load: every recorded close for the portfolio's tickers,
 * read over gRPC from the mock server (Security.Search by EXCH_TICKER, then
 * Price.Search by SECURITY_ID, as closes.ts does), plus the illustrative
 * holdings from data/portfolio.json, which FinTekkers does not serve.
 *
 * The page does the risk maths in the browser with $lib/var/risk, so
 * changing a quantity, the lookback or the confidence needs no round trip.
 * A failed ticker read is reported on that ticker; the rest still load.
 *
 * Extend here: read the holdings from Position.Search once the book lives
 * in FinTekkers, or compute the VaR on the server for an API endpoint.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import type { Portfolio, TickerHistory, VarPageData } from "../var/types";

export type { VarPageData } from "../var/types";

/** The recorded tickers: the ones FinTekkers holds ~3 years of closes for. */
export const TICKERS = ["SPY", "XLK", "TQQQ", "BTCUSD"] as const;

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data");

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function readPortfolio(dir = DATA_DIR): Portfolio {
  return JSON.parse(readFileSync(join(dir, "portfolio.json"), "utf8")) as Portfolio;
}

export async function loadVar(
  searches: Searches = defaultSearches(),
  dir = DATA_DIR
): Promise<VarPageData> {
  const portfolio = readPortfolio(dir);
  const tickers = [...new Set(portfolio.holdings.map((h) => h.ticker))];
  const series = await Promise.all(
    tickers.map(async (ticker): Promise<TickerHistory> => {
      try {
        const closes = await fetchClosesByIdentifier(ticker, IdentifierTypeProto.EXCH_TICKER, searches);
        return closes.length ? { ticker, closes } : { ticker, closes, error: "no closes recorded" };
      } catch (e) {
        return { ticker, closes: [], error: message(e) };
      }
    })
  );
  return { portfolio, series };
}
