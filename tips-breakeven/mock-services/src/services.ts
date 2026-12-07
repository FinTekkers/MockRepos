/**
 * MockRepos tips-breakeven: copied from fx-forwards (itself sigma-moves'),
 * plus two security filters the page uses, as ledger-service implements
 * them (InMemorySecurityStore): PRODUCT_TYPE EQUALS the enum's name (a
 * string_value, e.g. "TIPS"), and MATURITY_DATE compared with a packed
 * LocalDateProto (EQUALS, LESS_THAN(_OR_EQUALS), MORE_THAN(_OR_EQUALS)); a
 * security with no maturity counts as the earliest possible date, as
 * ledger-service's NO_DATE (LocalDate.MIN) does. The page also reads every
 * price on one day with no security filter, which Price.Search allows.
 *
 * The two RPCs the page calls, as pure functions over the Store:
 * a request message in, the streamed response messages out, or a
 * MockError. Messages are the @fintekkers/ledger-models classes. server.ts
 * wires these to grpc-js with the package's service definitions; every
 * other RPC on those services is left out, so grpc-js answers
 * UNIMPLEMENTED. Tests call these functions in-process, with no socket.
 *
 * The semantics follow the live services the page relies on:
 * - Security.Search (ledger-service): filters ANDed; an empty request is
 *   INVALID_ARGUMENT; one response holding every match.
 * - Price.Search (price-service-rust src/service/grpc.rs): SECURITY_ID and
 *   AS_OF filters, as_of / date_range / horizon bounds (inclusive), newest
 *   first, `limit` (unset → 1,000 with a "Results limited to 1000 records"
 *   warning; above 10,000 clamped silently), `truncated` + `row_cap` when
 *   more rows matched; TRADE_REPORT prices excluded unless asked for; one
 *   response message.
 * A filter the mock does not implement is rejected, never ignored.
 */
import { status } from "@grpc/grpc-js";
import {
  ErrorCode,
  FieldProto,
  IdentifierProto,
  LocalDateProto,
  LocalTimestampProto,
  Message,
  ProductTypeProto,
  PositionFilterOperator,
  PriceFrequencyProto,
  PriceHorizonProto,
  PriceSourceProto,
  QueryPriceRequestProto,
  QueryPriceResponseProto,
  QuerySecurityResponseProto,
  SummaryProto,
  UUIDProto,
  WarningProto,
  stampOwn,
  timestampMillis,
  type PriceProtoT,
  type QueryPriceRequestProtoT,
  type QueryPriceResponseProtoT,
  type QuerySecurityRequestProtoT,
  type QuerySecurityResponseProtoT,
  type SecurityProtoT,
} from "../../shared/ledger";
import type { Store } from "./store";

export class MockError extends Error {
  constructor(public code: status, message: string) {
    super(message);
  }
}

type FieldMapEntry = ReturnType<
  NonNullable<
    ReturnType<QueryPriceRequestProtoT["getSearchPriceInput"]>
  >["getFiltersList"]
>[number];
type LocalTimestamp = InstanceType<typeof LocalTimestampProto>;

const name = <T extends Record<string, string | number>>(e: T, v: number) =>
  (Object.keys(e).find((k) => e[k] === v) ?? String(v));
const fieldName = (f: FieldMapEntry) =>
  `${name(FieldProto, f.getField())} ${name(PositionFilterOperator, f.getOperator())}`;

/** Every LocalTimestampProto the live services read must name its zone. */
function checkZone(ts: LocalTimestamp | undefined, field: string): void {
  if (ts?.getTimestamp() && !ts.getTimeZone()) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      `Invalid filter: ${field}.time_zone is required but was empty (LocalTimestampProto.time_zone is required).`
    );
  }
}

const TYPE_PREFIX = "type.googleapis.com/";

/** A filter's packed value, decoded as `type` (whose name it must carry). */
function unpacked<T>(
  f: FieldMapEntry,
  type: { deserializeBinary(b: Uint8Array): T },
  typeName: string
): T {
  const any = f.getFieldValuePacked();
  const url = any?.getTypeUrl() ?? "";
  if (!any || (url && url !== `${TYPE_PREFIX}${typeName}`)) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      `filter ${fieldName(f)} needs a packed ${typeName}, not ${url || "nothing"}`
    );
  }
  return type.deserializeBinary(any.getValue_asU8());
}

const uuidB64 = (u: { getRawUuid_asB64(): string } | undefined) =>
  u?.getRawUuid_asB64() ?? "";

// ---------------------------------------------------------------- Security

const ymdKey = (d: { getYear(): number; getMonth(): number; getDay(): number } | undefined) =>
  d && d.getYear() ? d.getYear() * 10_000 + d.getMonth() * 100 + d.getDay() : -Infinity;

/** MATURITY_DATE against a packed LocalDateProto, any comparison. */
function maturityMatcher(f: FieldMapEntry): (s: SecurityProtoT) => boolean {
  const want = ymdKey(unpacked(f, LocalDateProto, "fintekkers.models.util.LocalDateProto"));
  const O = PositionFilterOperator;
  const cmp: Partial<Record<number, (a: number) => boolean>> = {
    [O.EQUALS]: (a) => a === want,
    [O.NOT_EQUALS]: (a) => a !== want,
    [O.LESS_THAN]: (a) => a < want,
    [O.LESS_THAN_OR_EQUALS]: (a) => a <= want,
    [O.MORE_THAN]: (a) => a > want,
    [O.MORE_THAN_OR_EQUALS]: (a) => a >= want,
  };
  const test = cmp[f.getOperator()];
  if (!test) {
    throw new MockError(status.UNIMPLEMENTED, `The mock does not implement ${fieldName(f)}`);
  }
  return (s) => test(ymdKey(s.getBondDetails()?.getMaturityDate()));
}

function securityMatcher(f: FieldMapEntry): (s: SecurityProtoT) => boolean {
  if (f.getField() === FieldProto.MATURITY_DATE) return maturityMatcher(f);
  if (f.getOperator() !== PositionFilterOperator.EQUALS) {
    throw new MockError(
      status.UNIMPLEMENTED,
      `The mock supports only EQUALS security filters, not ${fieldName(f)}`
    );
  }
  switch (f.getField()) {
    case FieldProto.IDENTIFIER: {
      const id = unpacked(f, IdentifierProto, "fintekkers.models.security.IdentifierProto");
      return (s) =>
        s
          .getIdentifiersList()
          .some(
            (i) =>
              i.getIdentifierValue() === id.getIdentifierValue() &&
              i.getIdentifierType() === id.getIdentifierType()
          );
    }
    case FieldProto.SECURITY_ID: {
      const id = uuidB64(unpacked(f, UUIDProto, "fintekkers.models.util.UUIDProto"));
      return (s) => uuidB64(s.getUuid()) === id;
    }
    case FieldProto.PRODUCT_TYPE: {
      const wanted = f.getStringValue();
      const value = (ProductTypeProto as unknown as Record<string, number>)[wanted];
      if (value === undefined) return () => false;
      return (s) => s.getProductType() === value;
    }
    case FieldProto.ASSET_CLASS:
      return (s) => s.getAssetClass() === f.getStringValue();
    case FieldProto.SECURITY_ISSUER_NAME:
      return (s) => s.getIssuerName() === f.getStringValue();
    default:
      throw new MockError(
        status.UNIMPLEMENTED,
        `The mock does not implement the security filter ${fieldName(f)}`
      );
  }
}

export function securitySearch(
  store: Store,
  request: QuerySecurityRequestProtoT,
  now = Date.now()
): QuerySecurityResponseProtoT[] {
  const filters = request.getSearchSecurityInput()?.getFiltersList() ?? [];
  const ids = request.getUuidsList().map(uuidB64);
  if (!filters.length && !ids.length) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      "There was no UUID list nor security filter in the request"
    );
  }
  checkZone(request.getAsOf(), "as_of");
  const asOfMs = timestampMillis(request.getAsOf());
  const asOf = Number.isNaN(asOfMs) ? now : asOfMs;
  const matchers = filters.map(securityMatcher);

  // The latest version of each security as of `asOf`.
  const latest = new Map<string, SecurityProtoT>();
  for (const s of store.securities) {
    const id = uuidB64(s.getUuid());
    const t = timestampMillis(s.getAsOf());
    if (!id || t > asOf) continue;
    const seen = latest.get(id);
    if (!seen || t >= timestampMillis(seen.getAsOf())) latest.set(id, s);
  }
  const found = [...latest.values()].filter(
    (s) =>
      (!ids.length || ids.includes(uuidB64(s.getUuid()))) &&
      matchers.every((m) => m(s))
  );
  const response = new QuerySecurityResponseProto();
  stampOwn(response);
  response.setSecurityResponseList(found);
  return [response];
}

// ------------------------------------------------------------------- Price

export const DEFAULT_LIMIT = 1_000;
export const MAX_SEARCH_RESULTS = 10_000;

/** An as_of bound: [ms, inclusive]. */
type Bound = [number, boolean];

const tighterUpper = (a: Bound | null, b: Bound): Bound =>
  !a || b[0] < a[0] || (b[0] === a[0] && !b[1]) ? b : a;
const tighterLower = (a: Bound | null, b: Bound): Bound =>
  !a || b[0] > a[0] || (b[0] === a[0] && !b[1]) ? b : a;

function addMonths(ms: number, months: number): number {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)
  ).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

/** price-service-rust's horizon_to_start; null means no lower bound. */
function horizonStart(horizon: number, anchor: number): number | null {
  const DAY = 86_400_000;
  const H = PriceHorizonProto;
  switch (horizon) {
    case H.PRICE_HORIZON_1_DAY:
      return anchor - DAY;
    case H.PRICE_HORIZON_5_DAYS:
      return anchor - 5 * DAY;
    case H.PRICE_HORIZON_1_WEEK:
      return anchor - 7 * DAY;
    case H.PRICE_HORIZON_1_MONTH:
      return addMonths(anchor, -1);
    case H.PRICE_HORIZON_6_MONTHS:
      return addMonths(anchor, -6);
    case H.PRICE_HORIZON_1_YEAR:
      return addMonths(anchor, -12);
    case H.PRICE_HORIZON_5_YEAR:
      return addMonths(anchor, -60);
    case H.PRICE_HORIZON_YEAR_TO_DATE:
      return Date.UTC(new Date(anchor).getUTCFullYear(), 0, 1);
    default:
      return null;
  }
}

function defaultLimitWarning() {
  const detail = new Message()
    .setMessageForUser(`Results limited to ${DEFAULT_LIMIT} records`)
    .setMessageForDeveloper(
      `In order to reduce accidental client/server load a default of ${DEFAULT_LIMIT} records is set. There may be additional records that you haven't received. You can change this behavior by adding a \`limit\` value in the request.`
    );
  const warning = new WarningProto().setCode(ErrorCode.WARNING).setDetail(detail);
  return new SummaryProto().setWarningsList([warning]);
}

export function priceSearch(
  store: Store,
  request: QueryPriceRequestProtoT,
  now = Date.now()
): QueryPriceResponseProtoT[] {
  // Limit: unset or < 1 → the default, with a warning; else clamp.
  const asked = request.getLimit();
  const limit = asked < 1 ? DEFAULT_LIMIT : Math.min(asked, MAX_SEARCH_RESULTS);

  if (request.getFrequency() !== PriceFrequencyProto.PRICE_FREQUENCY_UNSPECIFIED) {
    throw new MockError(
      status.UNIMPLEMENTED,
      "The mock does not implement frequency buckets"
    );
  }

  const priceIn = request.getUuidsList().map(uuidB64);
  let securityIn: string[] | null = null;
  const securityNotIn: string[] = [];
  let upper: Bound | null = null;
  let lower: Bound | null = null;

  for (const f of request.getSearchPriceInput()?.getFiltersList() ?? []) {
    const op = f.getOperator();
    const O = PositionFilterOperator;
    if (f.getField() === FieldProto.SECURITY_ID) {
      const id = uuidB64(unpacked(f, UUIDProto, "fintekkers.models.util.UUIDProto"));
      if (op === O.EQUALS) {
        securityIn = securityIn ? securityIn.filter((s) => s === id) : [id];
      } else if (op === O.NOT_EQUALS) {
        securityNotIn.push(id);
      } else {
        throw new MockError(
          status.INVALID_ARGUMENT,
          `search_price_input: filter ${fieldName(f)} is not supported; SECURITY_ID supports EQUALS and NOT_EQUALS`
        );
      }
    } else if (f.getField() === FieldProto.AS_OF) {
      const ts = unpacked(f, LocalTimestampProto, "fintekkers.models.util.LocalTimestampProto");
      const t = timestampMillis(ts);
      if (op === O.EQUALS || op === O.LESS_THAN_OR_EQUALS) upper = tighterUpper(upper, [t, true]);
      else if (op === O.LESS_THAN) upper = tighterUpper(upper, [t, false]);
      else if (op === O.MORE_THAN_OR_EQUALS) lower = tighterLower(lower, [t, true]);
      else if (op === O.MORE_THAN) lower = tighterLower(lower, [t, false]);
      else {
        throw new MockError(
          status.INVALID_ARGUMENT,
          `search_price_input: filter ${fieldName(f)} is not supported`
        );
      }
    } else {
      throw new MockError(
        status.INVALID_ARGUMENT,
        `search_price_input: filter ${fieldName(f)} is not supported; Search filters on SECURITY_ID and AS_OF`
      );
    }
  }

  checkZone(request.getAsOf(), "as_of");
  const asOf = timestampMillis(request.getAsOf());
  if (!Number.isNaN(asOf)) upper = tighterUpper(upper, [asOf, true]);
  const Case = QueryPriceRequestProto.TimeRangeCase;
  if (request.getTimeRangeCase() === Case.HORIZON) {
    const anchor = Number.isNaN(asOf) ? now : asOf;
    upper = tighterUpper(upper, [anchor, true]);
    const start = horizonStart(request.getHorizon(), anchor);
    if (start !== null) lower = tighterLower(lower, [start, true]);
  } else if (request.getTimeRangeCase() === Case.DATE_RANGE) {
    const range = request.getDateRange()!;
    checkZone(range.getStart(), "date_range.start");
    checkZone(range.getEnd(), "date_range.end");
    const start = timestampMillis(range.getStart());
    const end = timestampMillis(range.getEnd());
    if (!Number.isNaN(start)) lower = tighterLower(lower, [start, true]);
    if (!Number.isNaN(end)) upper = tighterUpper(upper, [end, true]);
  }
  const top: Bound = upper ?? [now, true];

  const sources = request.getPriceSourcesList();
  const kinds = request.getPriceKindsList();

  const matched = store.prices.filter((p) => {
    const t = timestampMillis(p.getAsOf());
    if (top[1] ? t > top[0] : t >= top[0]) return false;
    if (lower && (lower[1] ? t < lower[0] : t <= lower[0])) return false;
    const sec = uuidB64(p.getSecurity()?.getUuid());
    if (securityIn && !securityIn.includes(sec)) return false;
    if (securityNotIn.includes(sec)) return false;
    if (priceIn.length && !priceIn.includes(uuidB64(p.getUuid()))) return false;
    const source = p.getPriceSource();
    if (
      sources.length
        ? !sources.includes(source)
        : source === PriceSourceProto.TRADE_REPORT
    ) {
      return false;
    }
    return !kinds.length || kinds.includes(p.getPriceKind());
  });

  // ORDER BY asof DESC, securityid, primarykey
  const hex = (b64: string) => Buffer.from(b64, "base64").toString("hex");
  matched.sort(
    (a: PriceProtoT, b: PriceProtoT) =>
      timestampMillis(b.getAsOf()) - timestampMillis(a.getAsOf()) ||
      hex(uuidB64(a.getSecurity()?.getUuid())).localeCompare(
        hex(uuidB64(b.getSecurity()?.getUuid()))
      ) ||
      hex(uuidB64(a.getUuid())).localeCompare(hex(uuidB64(b.getUuid())))
  );

  const response = new QueryPriceResponseProto();
  stampOwn(response);
  response.setPriceResponseList(matched.slice(0, limit));
  if (asked < 1) response.setErrorsOrWarnings(defaultLimitWarning());
  if (matched.length > limit) {
    response.setTruncated(true);
    response.setRowCap(limit);
  }
  return [response];
}
