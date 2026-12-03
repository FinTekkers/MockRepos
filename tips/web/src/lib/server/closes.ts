/**
 * Every daily close the price service holds for one exchange ticker,
 * oldest first: one security search by EXCH_TICKER, then price searches by
 * SECURITY_ID, through the broker with the caller's key. Shared by the
 * homepage chart (US-250), /free/tech-vs-sp500 (US-339) and
 * /free/sigma-moves (US-341). Lives under src/lib/server/ so SvelteKit
 * refuses any client import of it. An unknown ticker gives []; errors
 * propagate to the caller's loader.
 *
 * US-347: the wrapper's PriceService.search() sets no `limit`, so the
 * service returned only its default 1,000 newest rows (with a warning the
 * wrapper drops). readAllPrices sets an explicit limit of
 * MAX_SEARCH_RESULTS on every request and, when a batch fills, reads back
 * in date windows that each stay under it. The service has no paging. Any
 * error or warning in a response throws: never a silently short history.
 *
 * US-350: free-tips and /data/prices read through readAllPrices too. A read
 * cut short throws PriceHistoryIncompleteError, so a page can say so.
 *
 * MockRepos: trimmed to what /free/tips uses (createPriceSearch,
 * readAllPrices, asOfMillis, PriceHistoryIncompleteError), verbatim apart
 * from the imports: ledger-models loads through "$ledger"
 * (shared/ledger.ts), and getServiceConnection is the mock's
 * (../grpc-auth.ts: plaintext to the mock gRPC server, no key).
 * fetchClosesByTicker and its Close type (the ticker pages') were removed.
 */
import { getServiceConnection } from "$lib/grpc-auth";
import {
  DateRangeProto,
  type PositionFilterProto,
  PriceClient,
  type PriceProto,
  QueryPriceRequestProto,
  type QueryPriceResponseProto,
  stampOwn,
  ZonedDateTime,
} from "$ledger";


/** price-service-rust's hard row ceiling per Search (src/service/grpc.rs);
 * a larger `limit` is clamped to it without a warning. */
export const MAX_SEARCH_RESULTS = 10_000;

/** The first window tried once an open-ended read fills: ~2,500 daily
 * closes, well under the ceiling. Windows halve while they fill. */
const INITIAL_SPAN_S = 10 * 366 * 24 * 60 * 60;
/** A window this short that still fills is too dense to read. */
const MIN_SPAN_S = 60;
/** Stops a misbehaving service from looping the read forever. */
const MAX_REQUESTS = 1_000;

/** A price read that could not return every stored row: a truncation
 * notice in errors_or_warnings, or a history too dense or long to read. */
export class PriceHistoryIncompleteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PriceHistoryIncompleteError";
  }
}

/** One price Search: every streamed response for `request`. */
export type PriceSearch = (
  request: QueryPriceRequestProto
) => Promise<QueryPriceResponseProto[]>;

/** Price Search through the broker with `apiKey`, as fixings.ts reads. */
export function createPriceSearch(apiKey?: string): PriceSearch {
  const conn = getServiceConnection(apiKey);
  const client = new PriceClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  return (request) =>
    new Promise((resolve, reject) => {
      const responses: QueryPriceResponseProto[] = [];
      const stream = client.search(request);
      stream.on("data", (response: QueryPriceResponseProto) =>
        responses.push(response)
      );
      stream.on("end", () => resolve(responses));
      stream.on("error", (err: unknown) => reject(err));
    });
}

/** Whole seconds, as a timestamp the request accepts. Whole seconds keep
 * ZonedDateTime.from's nanos right before 1970 too. */
function timestampAt(seconds: number) {
  return ZonedDateTime.from(new Date(seconds * 1000)).toProto();
}

/** Throws on any error or warning, e.g. "Results limited to 1000 records". */
function rejectWarnings(response: QueryPriceResponseProto): void {
  const summary = response.getErrorsOrWarnings();
  if (!summary) return;
  const problems = [...summary.getErrorsList(), ...summary.getWarningsList()];
  if (!problems.length) return;
  const text = problems
    .map((p) => p.getDetail()?.getMessageForUser() || `code ${p.getCode()}`)
    .join("; ");
  throw new PriceHistoryIncompleteError(
    `Price search returned an error or warning: ${text}`
  );
}

function priceKey(p: PriceProto): string {
  const ts = p.getAsOf()?.getTimestamp();
  return `${
    p.getUuid()?.getRawUuid_asB64() ?? ""
  }|${ts?.getSeconds()}.${ts?.getNanos()}`;
}

/**
 * Every price matching `filter` as of `now`, in no particular order. Each
 * request sets `limit = maxRows`; a batch that comes back with `maxRows`
 * rows, or marked truncated, may have more behind it.
 *
 * 1. Read everything up to `upper` (first `now`) with no lower bound. A
 *    short batch is the rest of the history: stop.
 * 2. Otherwise read the window [upper − span, upper], halving `span` while
 *    the window fills. Keep it, move `upper` to its start, go to 1.
 *
 * Each repeat of step 1 can return a full batch that only says "more", so
 * deep histories cost extra reads; XLK and SPY (under 10,000 closes) take
 * one. Both bounds are inclusive, so a boundary row comes back twice: rows
 * are de-duplicated on (uuid, as_of). No start date is assumed.
 */
export async function readAllPrices(
  search: PriceSearch,
  filter: PositionFilterProto,
  now: Date,
  maxRows = MAX_SEARCH_RESULTS
): Promise<PriceProto[]> {
  const rows = new Map<string, PriceProto>();
  let requests = 0;

  async function read(
    upperS: number,
    lowerS?: number
  ): Promise<{ prices: PriceProto[]; full: boolean }> {
    if (++requests > MAX_REQUESTS) {
      throw new PriceHistoryIncompleteError(
        `Price search did not finish within ${MAX_REQUESTS} requests`
      );
    }
    const request = new QueryPriceRequestProto();
    stampOwn(request);
    request.setAsOf(timestampAt(upperS));
    request.setSearchPriceInput(filter);
    request.setLimit(maxRows);
    if (lowerS !== undefined) {
      const range = new DateRangeProto();
      stampOwn(range);
      range.setStart(timestampAt(lowerS));
      range.setEnd(timestampAt(upperS));
      request.setDateRange(range);
    }
    const responses = await search(request);
    const prices: PriceProto[] = [];
    let truncated = false;
    for (const response of responses) {
      rejectWarnings(response);
      truncated ||= response.getTruncated();
      prices.push(...response.getPriceResponseList());
    }
    return { prices, full: truncated || prices.length >= maxRows };
  }

  const keep = (prices: PriceProto[]) => {
    for (const p of prices) rows.set(priceKey(p), p);
  };

  // Round up so a close stamped within `now`'s last second is included.
  let upperS = Math.ceil(now.getTime() / 1000);
  // The span only shrinks: after one dense stretch every older window stays
  // that narrow. Fine for daily closes, where it never shrinks at all.
  let spanS = INITIAL_SPAN_S;
  for (;;) {
    const open = await read(upperS);
    keep(open.prices);
    if (!open.full) break;

    for (;;) {
      const window = await read(upperS, upperS - spanS);
      if (!window.full) {
        keep(window.prices);
        break;
      }
      spanS = Math.floor(spanS / 2);
      if (spanS < MIN_SPAN_S) {
        throw new PriceHistoryIncompleteError(
          `Prices too dense to read under ${maxRows} rows per request`
        );
      }
    }
    upperS -= spanS;
  }
  return [...rows.values()];
}

export function asOfMillis(p: PriceProto): number {
  const ts = p.getAsOf()?.getTimestamp();
  if (!ts) throw new Error("Price search returned a price with no as_of");
  return ts.getSeconds() * 1000 + Math.floor(ts.getNanos() / 1e6);
}
