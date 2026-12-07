/**
 * The page's server load: every recorded close for the tickers, read over
 * gRPC from the mock server (Security.Search by EXCH_TICKER, then
 * Price.Search by SECURITY_ID, as closes.ts does).
 *
 * The page does the maths in the browser with $lib/corr/correlation, so
 * changing the series, the window or the pair needs no round trip. A
 * failed ticker read is reported on that ticker; the rest still load.
 *
 * Extend here: more tickers (add them to TICKERS and re-record), or
 * computing the matrix on the server for an API endpoint.
 */
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import type { CorrPageData, TickerHistory } from "../corr/types";

export type { CorrPageData } from "../corr/types";

/** The recorded tickers. SPY, XLK, TQQQ and BTCUSD have ~3 years of
 * closes in FinTekkers; AAPL and NVDA start on 13 Oct 2025. */
export const TICKERS = ["SPY", "XLK", "TQQQ", "BTCUSD", "AAPL", "NVDA"] as const;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function loadCorr(searches: Searches = defaultSearches()): Promise<CorrPageData> {
  const series = await Promise.all(
    TICKERS.map(async (ticker): Promise<TickerHistory> => {
      try {
        const closes = await fetchClosesByIdentifier(ticker, IdentifierTypeProto.EXCH_TICKER, searches);
        return closes.length ? { ticker, closes } : { ticker, closes, error: "no closes recorded" };
      } catch (e) {
        return { ticker, closes: [], error: message(e) };
      }
    })
  );
  return { series };
}
