/**
 * The page's server load: every recorded close for the six USD pairs and
 * the SOFR fixings, read over gRPC from the mock server (Security.Search by
 * identifier, then Price.Search by SECURITY_ID, as closes.ts does), plus the
 * static reference data FinTekkers does not serve: the holiday calendars
 * and the illustrative deposit rates, read from data/.
 *
 * The page does all the FX maths in the browser with $lib/fx (cross rates,
 * value dates, forward points), so changing pair, date or tenor needs no
 * round trip. A failed series read marks that series unavailable; the
 * other pairs still work.
 *
 * Extend here: more pairs (add the ticker to FX_PAIRS and record), a
 * per-currency rate series once FinTekkers has one, or computing the
 * quote on the server for an API endpoint.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";

export type { FxPageData } from "../fx/types";
import {
  CURRENCIES,
  isCurrency,
  type Close,
  type Currency,
  type DepositRates,
  type FxPageData,
  type HolidayCalendar,
  type HolidayCalendars,
  type PairHistory,
} from "../fx/types";

/** The FX_SPOT securities' EXCH_TICKERs, as the market quotes them. */
export const FX_PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY", "USD/CHF", "USD/CAD", "AUD/USD"] as const;
/** The SOFR series' SERIES_ID (product type SOFR_SERIES, percent). */
export const SOFR_ID = "SOFR";

/** data/prices/ file for a series: "EUR/USD" → "EUR-USD.jsonl". */
export const seriesFile = (id: string) => `${id.replace("/", "-")}.jsonl`;

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data");

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function readJson<T>(dir: string, file: string): T {
  return JSON.parse(readFileSync(join(dir, file), "utf8")) as T;
}

export function readHolidays(dir = DATA_DIR): HolidayCalendars {
  const out = {} as HolidayCalendars;
  for (const c of CURRENCIES) out[c] = readJson<HolidayCalendar>(dir, `holidays/${c}.json`);
  return out;
}

export function readDepositRates(dir = DATA_DIR): DepositRates {
  return readJson<DepositRates>(dir, "deposit-rates.json");
}

function splitPair(pair: string): [Currency, Currency] {
  const [base, quote] = pair.split("/");
  if (!isCurrency(base) || !isCurrency(quote)) throw new Error(`Not a pair: ${pair}`);
  return [base, quote];
}

export async function loadFx(
  searches: Searches = defaultSearches(),
  dir = DATA_DIR
): Promise<FxPageData> {
  const [pairs, sofr] = await Promise.all([
    Promise.all(
      FX_PAIRS.map(async (pair): Promise<PairHistory> => {
        const [base, quote] = splitPair(pair);
        try {
          const closes = await fetchClosesByIdentifier(
            pair,
            IdentifierTypeProto.EXCH_TICKER,
            searches
          );
          return { pair, base, quote, closes };
        } catch (e) {
          return { pair, base, quote, closes: [], error: message(e) };
        }
      })
    ),
    fetchClosesByIdentifier(SOFR_ID, IdentifierTypeProto.SERIES_ID, searches).then(
      (closes) => ({ closes }),
      (e) => ({ closes: [] as Close[], error: message(e) })
    ),
  ]);
  const dates = pairs.flatMap((p) => p.closes.map((c) => c.date)).sort();
  return {
    pairs,
    sofr,
    holidays: readHolidays(dir),
    depositRates: readDepositRates(dir),
    latestDate: dates.length ? dates[dates.length - 1] : null,
    earliestDate: dates.length ? dates[0] : null,
  };
}
