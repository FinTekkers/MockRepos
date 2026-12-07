/**
 * The page's server load: every recorded price for the series in SERIES,
 * read over gRPC from the mock server (Security.Search by identifier, then
 * Price.Search by SECURITY_ID, as closes.ts does), plus the holiday
 * calendars and the labelled synthetic FedInvest case from data/, which
 * FinTekkers does not serve.
 *
 * The page runs the checks in the browser with $lib/pv/checks, so editing a
 * threshold or switching scenario needs no round trip. A failed series read
 * is reported on that series; the rest still load.
 *
 * Extend here: read the series list from Security.Search (e.g. every
 * Treasury FedInvest prices), store the exceptions, or run the checks on a
 * schedule after each loader run instead of on page load.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchObservationsByIdentifier, type IdentifierType, type Searches } from "./closes";
import { DEFAULT_THRESHOLDS } from "../pv/checks";
import type { Holidays, Series, SeriesMeta, SyntheticFeed, ValidationPageData } from "../pv/types";

export type { ValidationPageData } from "../pv/types";

export interface SeriesSpec extends SeriesMeta {
  identifier: string;
  identifierType: IdentifierType;
  /** data/prices/<file> */
  file: string;
}

/** The recorded series: four Treasuries priced from FedInvest, an ETF,
 * a cryptocurrency and one FX pair, each from its own loader. */
export const SERIES: SeriesSpec[] = [
  { id: "912797TM9", identifier: "912797TM9", identifierType: IdentifierTypeProto.CUSIP, file: "912797TM9.jsonl", label: "T-bill 21 Jan 2027 (52-week)", source: "FedInvest", calendar: "SIFMA" },
  { id: "91282CJN2", identifier: "91282CJN2", identifierType: IdentifierTypeProto.CUSIP, file: "91282CJN2.jsonl", label: "T-note 4.375% 30 Nov 2028", source: "FedInvest", calendar: "SIFMA" },
  { id: "91282CPJ4", identifier: "91282CPJ4", identifierType: IdentifierTypeProto.CUSIP, file: "91282CPJ4.jsonl", label: "T-note 4% 15 Nov 2035", source: "FedInvest", calendar: "SIFMA" },
  { id: "912810UP1", identifier: "912810UP1", identifierType: IdentifierTypeProto.CUSIP, file: "912810UP1.jsonl", label: "T-bond 4.625% 15 Nov 2055", source: "FedInvest", calendar: "SIFMA" },
  { id: "SPY", identifier: "SPY", identifierType: IdentifierTypeProto.EXCH_TICKER, file: "SPY.jsonl", label: "SPDR S&P 500 ETF (SPY)", source: "Yahoo equity closes", calendar: "NYSE" },
  { id: "BTCUSD", identifier: "BTCUSD", identifierType: IdentifierTypeProto.EXCH_TICKER, file: "BTCUSD.jsonl", label: "Bitcoin / US dollar", source: "Yahoo crypto closes", calendar: "daily" },
  { id: "EUR/USD", identifier: "EUR/USD", identifierType: IdentifierTypeProto.EXCH_TICKER, file: "EUR-USD.jsonl", label: "EUR/USD spot", source: "FX loader", calendar: "weekdays" },
];

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data");

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const readJson = (dir: string, file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));

export function readHolidays(dir = DATA_DIR): Holidays {
  return readJson(dir, "calendars.json").holidays as Holidays;
}

export function readSynthetic(dir = DATA_DIR): SyntheticFeed {
  return readJson(dir, "synthetic/fedinvest-2026-11-27.json") as SyntheticFeed;
}

/** The last day every check expects prices for: the recording's last day. */
export const AS_OF = "2026-12-05";

export async function loadValidation(
  searches: Searches = defaultSearches(),
  dir = DATA_DIR
): Promise<ValidationPageData> {
  const series = await Promise.all(
    SERIES.map(async ({ identifier, identifierType, file: _file, ...meta }): Promise<Series> => {
      try {
        const observations = await fetchObservationsByIdentifier(identifier, identifierType, searches);
        return observations.length ? { ...meta, observations } : { ...meta, observations, error: "no prices recorded" };
      } catch (e) {
        return { ...meta, observations: [], error: message(e) };
      }
    })
  );
  return {
    series,
    holidays: readHolidays(dir),
    synthetic: readSynthetic(dir),
    defaults: { ...DEFAULT_THRESHOLDS, asOf: AS_OF },
  };
}
