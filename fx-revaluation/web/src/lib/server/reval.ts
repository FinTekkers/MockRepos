/**
 * The page's server load: every recorded close for the six USD pairs, read
 * over gRPC from the mock server (Security.Search by EXCH_TICKER, then
 * Price.Search by SECURITY_ID, as closes.ts does), plus the illustrative
 * book and its synthetic local prices, read from data/ (not gRPC data:
 * FinTekkers holds neither).
 *
 * The page does the revaluation and attribution in the browser with
 * $lib/reval, so changing a date needs no round trip. A failed pair read
 * marks that pair unavailable; the page then reports which currency it
 * cannot convert.
 *
 * Extend here: a real portfolio (Position.Search) and its recorded prices
 * in place of data/book.json and data/local-prices.json.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import { parsePair } from "../reval/fx";
import {
  isCurrency,
  type Book,
  type Currency,
  type LocalPrices,
  type PairHistory,
  type RevalPageData,
} from "../reval/types";

export type { RevalPageData } from "../reval/types";

/** The FX_SPOT securities' EXCH_TICKERs, as the market quotes them. */
export const FX_PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY", "USD/CHF", "USD/CAD", "AUD/USD"] as const;

/** data/prices/ file for a pair: "EUR/USD" → "EUR-USD.jsonl". */
export const seriesFile = (id: string) => `${id.replace("/", "-")}.jsonl`;

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data");

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function readJson<T>(dir: string, file: string): T {
  return JSON.parse(readFileSync(join(dir, file), "utf8")) as T;
}

export const readBook = (dir = DATA_DIR) => readJson<Book>(dir, "book.json");
export const readLocalPrices = (dir = DATA_DIR) => readJson<LocalPrices>(dir, "local-prices.json");

function splitPair(pair: string): [Currency, Currency] {
  const { base, quote } = parsePair(pair);
  if (!isCurrency(base) || !isCurrency(quote)) throw new Error(`Not a pair: ${pair}`);
  return [base, quote];
}

export async function loadReval(
  searches: Searches = defaultSearches(),
  dir = DATA_DIR
): Promise<RevalPageData> {
  const pairs = await Promise.all(
    FX_PAIRS.map(async (pair): Promise<PairHistory> => {
      const [base, quote] = splitPair(pair);
      try {
        const closes = await fetchClosesByIdentifier(pair, IdentifierTypeProto.EXCH_TICKER, searches);
        return { pair, base, quote, closes };
      } catch (e) {
        return { pair, base, quote, closes: [], error: message(e) };
      }
    })
  );
  const dates = pairs.flatMap((p) => p.closes.map((c) => c.date)).sort();
  return {
    pairs,
    book: readBook(dir),
    localPrices: readLocalPrices(dir),
    earliestDate: dates.length ? dates[0] : null,
    latestDate: dates.length ? dates[dates.length - 1] : null,
  };
}
