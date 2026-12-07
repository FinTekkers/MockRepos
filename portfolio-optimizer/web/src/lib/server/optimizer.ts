/**
 * The page's server load: every recorded close for the tickers, and the
 * latest SOFR fixing for the risk-free rate, read over gRPC from the mock
 * server (Security.Search by EXCH_TICKER or SERIES_ID, then Price.Search by
 * SECURITY_ID, as closes.ts does).
 *
 * The page does the maths in the browser with $lib/opt/optimizer, so
 * changing the assets, the window, the cap or the selected portfolio needs
 * no round trip. A failed read is reported on that ticker (or on the rate);
 * the rest still load.
 *
 * Extend here: more tickers (add them to TICKERS and re-record), or an API
 * endpoint that runs the optimiser on the server.
 */
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import type { OptPageData, RiskFree, TickerHistory } from "../opt/types";

export type { OptPageData } from "../opt/types";

/** The recorded tickers. SPY, XLK, TQQQ and BTCUSD have ~3 years of
 * closes in FinTekkers; AAPL and NVDA start on 13 Oct 2025. */
export const TICKERS = ["SPY", "XLK", "TQQQ", "BTCUSD", "AAPL", "NVDA"] as const;

/** The SOFR series' SERIES_ID (product type SOFR_SERIES = 35, percent). */
export const SOFR_ID = "SOFR";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function loadRiskFree(searches: Searches): Promise<RiskFree> {
  try {
    const fixings = await fetchClosesByIdentifier(SOFR_ID, IdentifierTypeProto.SERIES_ID, searches);
    const last = fixings[fixings.length - 1];
    return last ? { date: last.date, sofrPercent: last.close } : { date: null, sofrPercent: null, error: "no SOFR fixings recorded" };
  } catch (e) {
    return { date: null, sofrPercent: null, error: message(e) };
  }
}

export async function loadOptimizer(searches: Searches = defaultSearches()): Promise<OptPageData> {
  const [series, riskFree] = await Promise.all([
    Promise.all(
      TICKERS.map(async (ticker): Promise<TickerHistory> => {
        try {
          const closes = await fetchClosesByIdentifier(ticker, IdentifierTypeProto.EXCH_TICKER, searches);
          return closes.length ? { ticker, closes } : { ticker, closes, error: "no closes recorded" };
        } catch (e) {
          return { ticker, closes: [], error: message(e) };
        }
      })
    ),
    loadRiskFree(searches),
  ]);
  return { series, riskFree };
}
