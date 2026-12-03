/**
 * The two RPCs /free/corporate-bond/crwv-2030 calls, as pure functions over
 * the Store: a request message in, the response message(s) out, or a
 * MockError. Messages are the @fintekkers/ledger-models classes. server.ts
 * wires these to grpc-js with the package's service definitions; every
 * other RPC on those services is left out, so grpc-js answers
 * UNIMPLEMENTED. Tests call these functions in-process, with no socket.
 *
 * The semantics follow the live services the page relies on:
 * - Security.Search (ledger-service): filters ANDed (the page sends one,
 *   IDENTIFIER EQUALS the ISIN); the latest version of each security as of
 *   `as_of`; an empty request is INVALID_ARGUMENT; one streamed response
 *   holding every match; a LocalTimestampProto without time_zone is
 *   INVALID_ARGUMENT.
 * - Valuation.RunValuation (valuation-service): a replay. The mock does not
 *   price anything: it answers each request recorded from the live
 *   valuation-service (data/valuation.jsonl: the page's calls on load and
 *   the calculator grid in the README) with the live response, or the live
 *   error, and any other request with UNIMPLEMENTED "input not in the mock
 *   recording". Requests match on their bytes, less the clock-stamped
 *   asof_datetime (keys.ts).
 * A filter the mock does not implement is rejected, never ignored.
 */
import { status } from "@grpc/grpc-js";
import {
  FieldProto,
  IdentifierProto,
  LocalTimestampProto,
  PositionFilterOperator,
  QuerySecurityResponseProto,
  UUIDProto,
  stampOwn,
  timestampMillis,
  type QuerySecurityRequestProtoT,
  type QuerySecurityResponseProtoT,
  type SecurityProtoT,
  type ValuationRequestProto,
  type ValuationResponseProto,
} from "../../shared/ledger";
import { summarizeValuationRequest, valuationKey } from "./keys";
import type { Store } from "./store";

export class MockError extends Error {
  constructor(public code: status, message: string) {
    super(message);
  }
}

/** The details of the mock's answer to a valuation it has no recording for. */
export const NOT_RECORDED = "input not in the mock recording";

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

// --------------------------------------------------------------- Valuation

/**
 * The recorded live answer to `request` (keys.ts). A recorded live error is
 * raised with its code and details.
 */
export function runValuation(
  store: Store,
  request: ValuationRequestProto
): ValuationResponseProto {
  const recorded = store.valuations.get(valuationKey(request));
  if (!recorded) {
    const s = summarizeValuationRequest(request);
    throw new MockError(
      status.UNIMPLEMENTED,
      `${NOT_RECORDED}: the mock replays the valuation requests recorded from the live valuation-service (the page's own and the calculator grid in the README${store.grid ? `: clean prices ${store.grid.from} to ${store.grid.to} in steps of ${store.grid.step} at trade date ${store.grid.tradeDate}` : ""}), and this one is not among them (${s.measures.join(",")}, clean price ${s.cleanPrice}, trade date ${s.tradeDate ?? "unset"}, ${s.settlement ?? "no settlement convention"}, quantity ${s.directedQuantity ?? "unset"})`
    );
  }
  if ("error" in recorded) {
    throw new MockError(recorded.error.code, recorded.error.details);
  }
  return recorded.response;
}
