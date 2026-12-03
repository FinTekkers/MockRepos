/**
 * The three RPCs /free/etf/<ticker> calls, as pure functions over the
 * Store: a request message in, the response message(s) out, or a
 * MockError. Messages are the @fintekkers/ledger-models classes. server.ts
 * wires these to grpc-js with the package's service definitions; every
 * other RPC on those services is left out, so grpc-js answers
 * UNIMPLEMENTED. Tests call these functions in-process, with no socket.
 *
 * The semantics follow the live services the page relies on:
 * - Security.Search (ledger-service): filters ANDed; an empty request is
 *   INVALID_ARGUMENT; one response holding every match. (As in
 *   sigma-moves.)
 * - SecurityMetric.Search and GetLatest (price-service-rust
 *   src/security_metric/grpc.rs and queries.rs): see metricSearch and
 *   metricGetLatest. Every invalid request is INVALID_ARGUMENT with the
 *   service's message, before any result.
 * A field the mock does not implement (a knowledge-time `as_of`) is
 * rejected, never ignored.
 */
import { status } from "@grpc/grpc-js";
import {
  FieldProto,
  GetLatestSecurityMetricResponseProto,
  IdentifierProto,
  LocalTimestampProto,
  PositionFilterOperator,
  QuerySecurityResponseProto,
  SearchSecurityMetricResponseProto,
  SecurityMetricSeriesProto,
  SecurityMetricTypeProto,
  UUIDProto,
  ZonedDateTime,
  localDateIso,
  metricName,
  stampOwn,
  timestampMillis,
  type GetLatestSecurityMetricRequestProtoT,
  type GetLatestSecurityMetricResponseProtoT,
  type LocalDateProtoT,
  type QuerySecurityRequestProtoT,
  type QuerySecurityResponseProtoT,
  type SearchSecurityMetricRequestProtoT,
  type SearchSecurityMetricResponseProtoT,
  type SecurityProtoT,
} from "../../shared/ledger";
import { seriesKey, type StoredPoint, type Store } from "./store";

export class MockError extends Error {
  constructor(public code: status, message: string) {
    super(message);
  }
}

type FieldMapEntry = ReturnType<
  NonNullable<
    ReturnType<QuerySecurityRequestProtoT["getSearchSecurityInput"]>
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

function securityMatcher(f: FieldMapEntry): (s: SecurityProtoT) => boolean {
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

// ---------------------------------------------------------- SecurityMetric

/** Most points in one Search message (grpc.rs SEARCH_CHUNK_SIZE). */
export const SEARCH_CHUNK_SIZE = 1_000;

const KNOWN_METRICS: number[] = [
  SecurityMetricTypeProto.SHARES_OUTSTANDING,
  SecurityMetricTypeProto.NAV_PER_SHARE,
  SecurityMetricTypeProto.TOTAL_NET_ASSETS,
  SecurityMetricTypeProto.EXPENSE_RATIO,
];

const invalid = (message: string) =>
  new MockError(status.INVALID_ARGUMENT, message);

/** required_security_id: set and 16 bytes, else INVALID_ARGUMENT. */
function securityId(id: InstanceType<typeof UUIDProto> | undefined): string {
  if (!id) throw invalid("security has no UUID: cannot fetch its metrics");
  const raw = id.getRawUuid_asU8();
  if (raw.length === 0) throw invalid("security has no UUID: cannot fetch its metrics");
  if (raw.length !== 16) throw invalid("Invalid UUID length");
  return id.getRawUuid_asB64();
}

/** required_metrics: at least one known metric; repeats kept once, in order. */
function metrics(raw: number[]): number[] {
  if (!raw.length) throw invalid("At least one metric is required");
  const out: number[] = [];
  for (const m of raw) {
    if (!KNOWN_METRICS.includes(m)) {
      throw invalid(`unknown security metric: ${metricName(m)}`);
    }
    if (!out.includes(m)) out.push(m);
  }
  return out;
}

/** decode_date: a real calendar date as ISO, else "Invalid date". */
function date(d: LocalDateProtoT): string {
  const [y, m, day] = [d.getYear(), d.getMonth(), d.getDay()];
  const check = new Date(Date.UTC(y, m - 1, day));
  if (
    y < 1 ||
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== day
  ) {
    throw invalid("Invalid date");
  }
  return localDateIso(d);
}

/**
 * The live store keeps every past knowledge time; data/ holds only the
 * values current when it was recorded, so an `as_of` read can't be
 * answered and is refused rather than ignored.
 */
function noAsOf(as_of: InstanceType<typeof LocalTimestampProto> | undefined): void {
  if (as_of) {
    throw new MockError(
      status.UNIMPLEMENTED,
      "The mock holds current values only; SecurityMetric as_of reads are not implemented"
    );
  }
}

/** series_proto: one series stamped with the knowledge time `now` (UTC). */
function seriesProto(
  idB64: string,
  metric: number,
  now: number,
  points: StoredPoint[]
) {
  const asOf = ZonedDateTime.from(new Date(now)).toProto().setTimeZone("UTC");
  return stampOwn(new SecurityMetricSeriesProto())
    .setSecurityId(new UUIDProto().setRawUuid(idB64))
    .setMetric(metric as never)
    .setAsOf(asOf)
    .setPointsList(points.map((p) => p.proto));
}

/** The points of one series from `from` to `to`, both inclusive (RANGE_SQL). */
function range(store: Store, key: string, from: string, to: string): StoredPoint[] {
  return (store.series.get(key) ?? []).filter((p) => p.date >= from && p.date <= to);
}

/**
 * SecurityMetric.Search: every stored point of each requested metric for
 * one security from start_date to end_date, both inclusive (an unset bound
 * is open), ascending by date. Metrics in request order (a repeat once);
 * each series in messages of at most SEARCH_CHUNK_SIZE points, or one
 * message with no points when nothing is stored. Each message carries the
 * security, the metric and the read's knowledge time (now, UTC).
 *
 * INVALID_ARGUMENT: no or malformed security_id, no metric, an unknown
 * metric, a non-calendar date, start after end.
 */
export function metricSearch(
  store: Store,
  request: SearchSecurityMetricRequestProtoT,
  now = Date.now()
): SearchSecurityMetricResponseProtoT[] {
  const id = securityId(request.getSecurityId());
  const ms = metrics(request.getMetricsList());
  const start = request.getStartDate();
  const end = request.getEndDate();
  const from = start ? date(start) : "0001-01-01";
  const to = end ? date(end) : "9999-12-31";
  if (from > to) throw invalid(`from date ${from} is after to date ${to}`);
  noAsOf(request.getAsOf());

  const out: SearchSecurityMetricResponseProtoT[] = [];
  for (const metric of ms) {
    const points = range(store, seriesKey(id, metric), from, to);
    const chunks: StoredPoint[][] = [];
    for (let i = 0; i < points.length; i += SEARCH_CHUNK_SIZE) {
      chunks.push(points.slice(i, i + SEARCH_CHUNK_SIZE));
    }
    if (!chunks.length) chunks.push([]);
    for (const chunk of chunks) {
      out.push(
        stampOwn(new SearchSecurityMetricResponseProto()).setSeries(
          seriesProto(id, metric, now, chunk)
        )
      );
    }
  }
  return out;
}

/**
 * SecurityMetric.GetLatest: for each security (request order, a repeat
 * once) and then each metric, one series holding the latest stored point
 * on or before `date`, or no points when there is none.
 *
 * INVALID_ARGUMENT: no security_ids or a malformed one, no metric, an
 * unknown metric, no date or a non-calendar one.
 */
export function metricGetLatest(
  store: Store,
  request: GetLatestSecurityMetricRequestProtoT,
  now = Date.now()
): GetLatestSecurityMetricResponseProtoT {
  const raw = request.getSecurityIdsList();
  if (!raw.length) throw invalid("security has no UUID: cannot fetch its metrics");
  const ids: string[] = [];
  for (const r of raw) {
    const id = securityId(r);
    if (!ids.includes(id)) ids.push(id);
  }
  const ms = metrics(request.getMetricsList());
  const d = request.getDate();
  if (!d) throw invalid("Missing date");
  const on = date(d);
  noAsOf(request.getAsOf());

  const series = ids.flatMap((id) =>
    ms.map((metric) => {
      const points = range(store, seriesKey(id, metric), "0001-01-01", on);
      return seriesProto(id, metric, now, points.slice(-1));
    })
  );
  return stampOwn(new GetLatestSecurityMetricResponseProto()).setSeriesList(series);
}
