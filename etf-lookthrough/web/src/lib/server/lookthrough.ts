/**
 * The page's server load: the illustrative account valued at recorded
 * closes (read over gRPC from the mock server: Security.Search by
 * EXCH_TICKER, then Price.Search by SECURITY_ID, as closes.ts does), SPY's
 * holdings from data/ (holdings.ts), and the look-through figures from
 * $lib/lookthrough/lookthrough.ts.
 *
 * The valuation date is the latest holdings date, and every position is
 * priced at its close on that date, so the fund's weights and the prices
 * line up.
 *
 * Extend here: a real account (Position.Search), a valuation-date picker,
 * more funds (each needs holdings and a close).
 */
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import { readHoldings, type FundHoldings } from "./holdings";
import {
  concentration,
  lookThrough,
  overlapWithFund,
  sectorBreakdown,
  securityInfo,
  valuePositions,
  weightChanges,
} from "../lookthrough/lookthrough";
import type { LookthroughPageData, Position, TickerHistory } from "../lookthrough/types";

export type { LookthroughPageData } from "../lookthrough/types";

/** The recorded tickers: SPY and the three single stocks FinTekkers has. */
export const TICKERS = ["SPY", "AAPL", "MSFT", "NVDA"] as const;

/** ILLUSTRATIVE account: invented quantities, not anyone's real holdings. */
export const ACCOUNT_LABEL = "Illustrative account (synthetic quantities)";
export const ACCOUNT: Position[] = [
  { ticker: "SPY", quantity: 400 },
  { ticker: "AAPL", quantity: 300 },
  { ticker: "MSFT", quantity: 120 },
  { ticker: "NVDA", quantity: 500 },
];

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Each ticker's close on `date`, or an error naming what is missing. */
export function closesOn(series: TickerHistory[], date: string): { prices: Record<string, number>; errors: string[] } {
  const prices: Record<string, number> = {};
  const errors: string[] = [];
  for (const s of series) {
    if (s.error) errors.push(`${s.ticker}: ${s.error}`);
    const c = s.closes.find((x) => x.date === date);
    if (c) prices[s.ticker] = c.close;
    else if (!s.error) errors.push(`${s.ticker}: no close on ${date}`);
  }
  return { prices, errors };
}

export async function loadLookthrough(
  searches: Searches = defaultSearches(),
  holdings: FundHoldings = readHoldings(),
  account: Position[] = ACCOUNT
): Promise<LookthroughPageData> {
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
  const snaps = holdings.snapshots;
  const latest = snaps[snaps.length - 1];
  const { prices, errors } = closesOn(series, latest.asOf);
  const priced = account.filter((p) => prices[p.ticker] !== undefined);
  const positions = valuePositions(priced, prices);
  const exposures = lookThrough(positions, { SPY: latest }, securityInfo(snaps));
  return {
    accountLabel: ACCOUNT_LABEL,
    valuationDate: latest.asOf,
    positions,
    accountValue: positions.reduce((s, p) => s + p.value, 0),
    exposures,
    sectors: sectorBreakdown(exposures),
    concentration: concentration(exposures, 10),
    overlap: overlapWithFund(exposures, latest),
    changes: snaps.length > 1 ? weightChanges(snaps[snaps.length - 2], latest) : null,
    holdingsDates: snaps.map((s) => s.asOf),
    weightSum: holdings.weightSums[holdings.weightSums.length - 1],
    errors,
  };
}
