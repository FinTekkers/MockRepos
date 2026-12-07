/**
 * The page's server load: every recorded close for the four tickers, read
 * over gRPC from the mock server (Security.Search by EXCH_TICKER, then
 * Price.Search by SECURITY_ID, as closes.ts does). Adapted from
 * var-calculator's lib/server/var.ts, without the portfolio.
 *
 * The page does the volatility maths in the browser with $lib/vol/vol, so
 * switching ticker needs no round trip. A failed ticker read is reported on
 * that ticker; the rest still load.
 *
 * Extend here: more tickers (anything FinTekkers has closes for), or a JSON
 * endpoint serving computeVol's view.
 */
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import { periodsPerYear } from "../vol/vol";
import type { TickerHistory, VolPageData } from "../vol/types";

export type { VolPageData } from "../vol/types";

/** The recorded tickers: the ones FinTekkers holds ~3 years of closes for. */
export const TICKERS = ["SPY", "XLK", "TQQQ", "BTCUSD"] as const;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function loadVol(searches: Searches = defaultSearches()): Promise<VolPageData> {
  const series = await Promise.all(
    TICKERS.map(async (ticker): Promise<TickerHistory> => {
      const ppy = periodsPerYear(ticker);
      try {
        const closes = await fetchClosesByIdentifier(ticker, IdentifierTypeProto.EXCH_TICKER, searches);
        return closes.length
          ? { ticker, periodsPerYear: ppy, closes }
          : { ticker, periodsPerYear: ppy, closes, error: "no closes recorded" };
      } catch (e) {
        return { ticker, periodsPerYear: ppy, closes: [], error: message(e) };
      }
    })
  );
  return { series };
}
