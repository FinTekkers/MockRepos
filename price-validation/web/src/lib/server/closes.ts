/**
 * Every price the price service holds for one security, oldest first: one
 * security search by identifier, then price searches by SECURITY_ID. Lives
 * under src/lib/server/ so SvelteKit refuses any client import of it. An
 * unknown identifier gives []; errors propagate to the caller's loader.
 *
 * MockRepos price-validation: copied from var-calculator's closes.ts (itself
 * from fx-forwards and sigma-moves, i.e. ui-service's src/lib/server/closes.ts
 * pointed at the mock). Changes: the default address is 127.0.0.1:50079, and
 * fetchClosesByIdentifier became fetchObservationsByIdentifier, which keeps
 * price, bid and ask as given (each null when unset) instead of throwing on a
 * price with no value: a missing end-of-day price is exactly what this
 * project looks for. readAllPrices and the request builders are unchanged;
 * scripts/record.ts sends exactly these requests to the live services.
 *
 * US-347: readAllPrices sets an explicit limit of MAX_SEARCH_RESULTS on
 * every request and, when a batch fills, reads back in date windows that
 * each stay under it. The service has no paging. Any error or warning in a
 * response throws: never a silently short history.
 */
import * as grpc from "@grpc/grpc-js";
import {
  DateRangeProto,
  FieldProto,
  Identifier,
  IdentifierProto,
  IdentifierTypeProto,
  PositionFilter,
  PriceClient,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  SecurityClient,
  UUID,
  ZonedDateTime,
  decimalString,
  stampOwn,
  type PositionFilterProtoT,
  type PriceProtoT,
  type QueryPriceRequestProtoT,
  type QueryPriceResponseProtoT,
  type QuerySecurityRequestProtoT,
  type QuerySecurityResponseProtoT,
  type SecurityProtoT,
} from "../../../../shared/ledger";
import type { Observation } from "$lib/pv/types";

/** The mock gRPC server, serving Security and Price as the broker does. */
export const GRPC_ADDR = process.env.MOCK_GRPC_ADDR ?? "127.0.0.1:50079";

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
  request: QueryPriceRequestProtoT
) => Promise<QueryPriceResponseProtoT[]>;

/** One security Search: every streamed response for `request`. */
export type SecuritySearch = (
  request: QuerySecurityRequestProtoT
) => Promise<QuerySecurityResponseProtoT[]>;

function collect<Req, Res>(
  client: grpc.Client
): (request: Req) => Promise<Res[]> {
  return (request) =>
    new Promise((resolve, reject) => {
      const responses: Res[] = [];
      const stream = (client as any).search(request);
      stream.on("data", (response: Res) => responses.push(response));
      stream.on("end", () => resolve(responses));
      stream.on("error", (err: unknown) => reject(err));
    });
}

let priceClient: grpc.Client | null = null;
let securityClient: grpc.Client | null = null;

/** Price Search on `addr` (default: the mock server). */
export function createPriceSearch(addr = GRPC_ADDR): PriceSearch {
  const client =
    addr === GRPC_ADDR && priceClient
      ? priceClient
      : new PriceClient(addr, grpc.credentials.createInsecure());
  if (addr === GRPC_ADDR) priceClient = client;
  return collect(client);
}

/** Security Search on `addr` (default: the mock server). */
export function createSecuritySearch(addr = GRPC_ADDR): SecuritySearch {
  const client =
    addr === GRPC_ADDR && securityClient
      ? securityClient
      : new SecurityClient(addr, grpc.credentials.createInsecure());
  if (addr === GRPC_ADDR) securityClient = client;
  return collect(client);
}

/** Whole seconds, as a timestamp the request accepts. Whole seconds keep
 * ZonedDateTime.from's nanos right before 1970 too. */
function timestampAt(seconds: number) {
  return ZonedDateTime.from(new Date(seconds * 1000)).toProto();
}

/** Throws on any error or warning, e.g. "Results limited to 1000 records". */
function rejectWarnings(response: QueryPriceResponseProtoT): void {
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

function priceKey(p: PriceProtoT): string {
  const ts = p.getAsOf()?.getTimestamp();
  return `${
    p.getUuid()?.getRawUuid_asB64() ?? ""
  }|${ts?.getSeconds()}.${ts?.getNanos()}`;
}

/** The page's price request: as of `upperS`, optionally from `lowerS`. */
export function priceSearchRequest(
  filter: PositionFilterProtoT,
  maxRows: number,
  upperS: number,
  lowerS?: number
): QueryPriceRequestProtoT {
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
  return request;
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
 * Both bounds are inclusive, so a boundary row comes back twice: rows are
 * de-duplicated on (uuid, as_of). No start date is assumed.
 */
export async function readAllPrices(
  search: PriceSearch,
  filter: PositionFilterProtoT,
  now: Date,
  maxRows = MAX_SEARCH_RESULTS
): Promise<PriceProtoT[]> {
  const rows = new Map<string, PriceProtoT>();
  let requests = 0;

  async function read(
    upperS: number,
    lowerS?: number
  ): Promise<{ prices: PriceProtoT[]; full: boolean }> {
    if (++requests > MAX_REQUESTS) {
      throw new PriceHistoryIncompleteError(
        `Price search did not finish within ${MAX_REQUESTS} requests`
      );
    }
    const responses = await search(
      priceSearchRequest(filter, maxRows, upperS, lowerS)
    );
    const prices: PriceProtoT[] = [];
    let truncated = false;
    for (const response of responses) {
      rejectWarnings(response);
      truncated ||= response.getTruncated();
      prices.push(...response.getPriceResponseList());
    }
    return { prices, full: truncated || prices.length >= maxRows };
  }

  const keep = (prices: PriceProtoT[]) => {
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

export function asOfMillis(p: PriceProtoT): number {
  const ts = p.getAsOf()?.getTimestamp();
  if (!ts) throw new Error("Price search returned a price with no as_of");
  return ts.getSeconds() * 1000 + Math.floor(ts.getNanos() / 1e6);
}

/** A DecimalValueProto as a number; null when unset or empty. */
function numberOf(d: Parameters<typeof decimalString>[0] | undefined): number | null {
  const value = decimalString(d);
  return value ? Number(value) : null;
}

/** One stored price as the checks see it: the UTC date and the three values. */
export function observationOf(p: PriceProtoT): Observation {
  return {
    date: new Date(asOfMillis(p)).toISOString().slice(0, 10),
    price: p.hasPrice() ? numberOf(p.getPrice()) : null,
    bid: p.hasBid() ? numberOf(p.getBid()) : null,
    ask: p.hasAsk() ? numberOf(p.getAsk()) : null,
  };
}

/** An identifier type, e.g. IdentifierTypeProto.EXCH_TICKER. */
export type IdentifierType =
  (typeof IdentifierTypeProto)[keyof typeof IdentifierTypeProto];

/** FetchSecurity's identifier search: `type` = `value`, as of now. */
export function securitySearchRequest(
  value: string,
  type: IdentifierType = IdentifierTypeProto.EXCH_TICKER
): QuerySecurityRequestProtoT {
  const filter = new PositionFilter();
  const identifierProto = new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value.trim());
  filter.addObjectFilter(FieldProto.IDENTIFIER, new Identifier(identifierProto));
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(ZonedDateTime.now().toProto());
  request.setSearchSecurityInput(filter.toProto());
  return request;
}

/** The SECURITY_ID filter the page's price reads use. */
export function securityIdFilter(uuidStr: string) {
  const filter = new PositionFilter();
  // Same cast as /data/prices: the wrapper's addObjectFilter declares only
  // Identifier, but the runtime accepts a UUID for SECURITY_ID.
  filter.addObjectFilter(
    FieldProto.SECURITY_ID,
    new UUID(UUID.fromString(uuidStr)) as unknown as InstanceType<
      typeof Identifier
    >
  );
  return filter.toProto();
}

async function securitiesByIdentifier(
  value: string,
  type: IdentifierType,
  search: SecuritySearch
): Promise<SecurityProtoT[]> {
  const responses = await search(securitySearchRequest(value, type));
  return responses.flatMap((r) => r.getSecurityResponseList());
}

export interface Searches {
  security: SecuritySearch;
  price: PriceSearch;
}

/** The mock server's two searches (the page's default). */
export function defaultSearches(): Searches {
  return { security: createSecuritySearch(), price: createPriceSearch() };
}

export async function fetchObservationsByIdentifier(
  value: string,
  type: IdentifierType,
  searches: Searches = defaultSearches(),
  now = new Date()
): Promise<Observation[]> {
  const matches = await securitiesByIdentifier(value, type, searches.security);
  const sec = matches
    .map((s) => UUID.fromUUIDProto(s.getUuid()))
    .find((u) => u !== undefined);
  if (!sec) return [];

  const protos = await readAllPrices(searches.price, securityIdFilter(sec.toString()), now);
  return protos
    .sort((a, b) => asOfMillis(a) - asOfMillis(b))
    .map(observationOf);
}
