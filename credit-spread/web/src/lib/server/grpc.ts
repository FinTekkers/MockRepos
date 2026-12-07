/**
 * The page's gRPC reads and their request builders. Lives under
 * src/lib/server/ so SvelteKit refuses any client import of it.
 *
 * MockRepos credit-spread: copied from yield-curve/web/src/lib/server/grpc.ts
 * (itself trimmed from fx-forwards / sigma-moves' closes.ts). Added: the
 * ISIN security search and the one-security price history builders. All
 * builders are exported so scripts/record.ts sends exactly these requests
 * to the live services.
 *
 * - Security.Search by IDENTIFIER EQUALS ISIN (the bond; the identifier
 *   branch of ui-service's FetchSecurity, as in sigma-moves).
 * - Security.Search, one call per product type: PRODUCT_TYPE EQUALS
 *   "TBILL" / "TREASURY_NOTE" / "TREASURY_BOND" (ledger-service matches the
 *   ProductTypeProto name; see InMemorySecurityStore.PRODUCT_TYPE_ATTR).
 * - Price.Search by SECURITY_ID over a date_range (the bond's history).
 * - Price.Search, one call per bond price date: every price stamped on that
 *   UTC day (date_range [D 00:00:00Z, D 23:59:59Z], limit 10,000).
 *   FedInvest and iFAST closes are stamped 00:00 UTC.
 */
import * as grpc from "@grpc/grpc-js";
import {
  DateRangeProto,
  FieldProto,
  Identifier,
  IdentifierProto,
  IdentifierTypeProto,
  UUID,
  PositionFilter,
  PriceClient,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  SecurityClient,
  ZonedDateTime,
  stampOwn,
  type QueryPriceRequestProtoT,
  type QueryPriceResponseProtoT,
  type QuerySecurityRequestProtoT,
  type QuerySecurityResponseProtoT,
} from "../../../../shared/ledger";

/** The mock gRPC server, serving Security and Price as the broker does. */
export const GRPC_ADDR = process.env.MOCK_GRPC_ADDR ?? "127.0.0.1:50087";

/** price-service-rust's hard row ceiling per Search (src/service/grpc.rs). */
export const MAX_SEARCH_RESULTS = 10_000;

/** The nominal Treasury product types the curve reads. */
export const PRODUCT_TYPES = ["TBILL", "TREASURY_NOTE", "TREASURY_BOND"] as const;
export type ProductTypeName = (typeof PRODUCT_TYPES)[number];

export type PriceSearch = (r: QueryPriceRequestProtoT) => Promise<QueryPriceResponseProtoT[]>;
export type SecuritySearch = (
  r: QuerySecurityRequestProtoT
) => Promise<QuerySecurityResponseProtoT[]>;

export interface Searches {
  security: SecuritySearch;
  price: PriceSearch;
}

function collect<Req, Res>(client: grpc.Client): (request: Req) => Promise<Res[]> {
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

/** Price Search on `addr` (default: the mock server, one shared client). */
export function createPriceSearch(addr = GRPC_ADDR): PriceSearch {
  const client =
    addr === GRPC_ADDR && priceClient
      ? priceClient
      : new PriceClient(addr, grpc.credentials.createInsecure());
  if (addr === GRPC_ADDR) priceClient = client;
  return collect(client);
}

/** Security Search on `addr` (default: the mock server, one shared client). */
export function createSecuritySearch(addr = GRPC_ADDR): SecuritySearch {
  const client =
    addr === GRPC_ADDR && securityClient
      ? securityClient
      : new SecurityClient(addr, grpc.credentials.createInsecure());
  if (addr === GRPC_ADDR) securityClient = client;
  return collect(client);
}

export function defaultSearches(): Searches {
  return { security: createSecuritySearch(), price: createPriceSearch() };
}

/** A LocalTimestampProto at `ms` (UTC zone set, as the services require). */
function timestampAt(ms: number) {
  return ZonedDateTime.from(new Date(ms)).toProto();
}

/** Throws on any error or warning, or a truncated response. */
export function rejectIncomplete(response: QueryPriceResponseProtoT): void {
  const summary = response.getErrorsOrWarnings();
  const problems = summary ? [...summary.getErrorsList(), ...summary.getWarningsList()] : [];
  if (problems.length) {
    const text = problems
      .map((p) => p.getDetail()?.getMessageForUser() || `code ${p.getCode()}`)
      .join("; ");
    throw new Error(`Price search returned an error or warning: ${text}`);
  }
  if (response.getTruncated()) {
    throw new Error(`Price search was truncated at ${response.getRowCap()} rows`);
  }
}

/** Security.Search: every security of one product type, as of `asOfMs`. */
export function productTypeSearchRequest(
  productType: ProductTypeName,
  asOfMs = Date.now()
): QuerySecurityRequestProtoT {
  const filter = new PositionFilter();
  filter.addEqualsStringFilter(FieldProto.PRODUCT_TYPE, productType);
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(asOfMs));
  request.setSearchSecurityInput(filter.toProto());
  return request;
}

/** Price.Search: every price stamped on the UTC day `date` (YYYY-MM-DD). */
export function pricesOnDateRequest(date: string): QueryPriceRequestProtoT {
  const start = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(start)) throw new Error(`Not a date: ${date}`);
  const end = start + 86_399_000;
  const request = new QueryPriceRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(end));
  request.setLimit(MAX_SEARCH_RESULTS);
  const range = new DateRangeProto();
  stampOwn(range);
  range.setStart(timestampAt(start));
  range.setEnd(timestampAt(end));
  request.setDateRange(range);
  return request;
}

/** Security.Search: the security with ISIN `isin`, as of `asOfMs`. */
export function isinSearchRequest(isin: string, asOfMs = Date.now()): QuerySecurityRequestProtoT {
  const filter = new PositionFilter();
  const id = new IdentifierProto()
    .setIdentifierType(IdentifierTypeProto.ISIN)
    .setIdentifierValue(isin.trim());
  filter.addObjectFilter(FieldProto.IDENTIFIER, new Identifier(id));
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(asOfMs));
  request.setSearchSecurityInput(filter.toProto());
  return request;
}

/** Price.Search: one security's prices stamped from `from` to `to` (UTC days, inclusive). */
export function securityPricesRequest(uuid: string, from: string, to: string): QueryPriceRequestProtoT {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`) + 86_399_000;
  if (Number.isNaN(start) || Number.isNaN(end)) throw new Error(`Not a date range: ${from}..${to}`);
  const filter = new PositionFilter();
  // Same cast as sigma-moves: the wrapper declares only Identifier, but the
  // runtime packs a UUID for SECURITY_ID.
  filter.addObjectFilter(
    FieldProto.SECURITY_ID,
    new UUID(UUID.fromString(uuid)) as unknown as InstanceType<typeof Identifier>
  );
  const request = new QueryPriceRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(end));
  request.setLimit(MAX_SEARCH_RESULTS);
  request.setSearchPriceInput(filter.toProto());
  const range = new DateRangeProto();
  stampOwn(range);
  range.setStart(timestampAt(start));
  range.setEnd(timestampAt(end));
  request.setDateRange(range);
  return request;
}
