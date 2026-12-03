/**
 * The one RPC /free/soma calls, Position.Search, as a pure function over
 * the Store: a request message in, the streamed response messages out, or
 * a MockError. Messages are the @fintekkers/ledger-models classes.
 * server.ts wires it to grpc-js with the package's service definition;
 * every other Position RPC is left out, so grpc-js answers UNIMPLEMENTED.
 * Tests call it in-process, with no socket.
 *
 * The data is the ledger's aggregated answers to the page's five searches
 * (data/index.json), not SOMA's transactions, so the mock answers exactly
 * those searches and rejects anything else. It does not aggregate.
 *
 * The semantics follow ledger-service's PositionAPIGRPCImpl.search, as far
 * as the page relies on them:
 * - no measures means DIRECTED_QUANTITY; UNKNOWN position type means
 *   TRANSACTION and UNKNOWN view means DEFAULT_VIEW;
 * - the order of `fields` and `measures` does not matter;
 * - positions come in responses of at most 1,000, each echoing the
 *   request; the warnings (errors_or_warnings) ride on the first response
 *   only; with no positions, one response carries the warnings, or none is
 *   sent when there are none;
 * - closed positions (DIRECTED_QUANTITY exactly 0) are already omitted in
 *   the recorded answers (LS-232).
 * Rejected (never ignored): a filter other than PORTFOLIO_NAME EQUALS and
 * TRADE_DATE LESS_THAN_OR_EQUALS, an as_of with no time_zone, and any
 * search that is not one of the recorded ones (another portfolio, week,
 * as_of, grouping or measure): INVALID_ARGUMENT naming what was asked.
 */
import { status } from "@grpc/grpc-js";
import {
  FieldProto,
  LocalDateProto,
  MeasureProto,
  PositionFilterOperator,
  PositionTypeProto,
  PositionViewProto,
  QueryPositionResponseProto,
  type QueryPositionRequestProtoT,
  type QueryPositionResponseProtoT,
} from "../../shared/ledger";
import type { RecordedSearch, Store } from "./store";

export class MockError extends Error {
  constructor(public code: status, message: string) {
    super(message);
  }
}

/** ledger-service's Lists.partition(positions, 1000). */
export const CHUNK_SIZE = 1000;

/** What a Position.Search asks for, normalised as the service reads it. */
interface Asked {
  positionType: number;
  positionView: number;
  fields: string;
  measures: string;
  portfolioName: string;
  /** TRADE_DATE on or before this ISO date. */
  tradeDateOnOrBefore: string;
  /** as_of instant, `seconds.nanos`. */
  asOf: string;
}

const iso = (d: InstanceType<typeof LocalDateProto>) =>
  `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(d.getDay()).padStart(2, "0")}`;

const LOCAL_DATE_URL = "type.googleapis.com/fintekkers.models.util.LocalDateProto";

/** The request as the service reads it, or a MockError for what the mock
 * does not implement. */
export function asked(request: QueryPositionRequestProtoT): Asked {
  const asOf = request.getAsOf();
  if (!asOf || !asOf.getTimestamp()) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      "as_of is required: the recorded searches are as of a given time, not now."
    );
  }
  if (!asOf.getTimeZone()) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      "as_of.time_zone is required but was empty (LocalTimestampProto.time_zone is required)."
    );
  }
  let portfolioName: string | null = null;
  let tradeDate: string | null = null;
  for (const f of request.getFilterFields()?.getFiltersList() ?? []) {
    if (
      f.getField() === FieldProto.PORTFOLIO_NAME &&
      f.getOperator() === PositionFilterOperator.EQUALS &&
      f.getStringValue() &&
      portfolioName === null
    ) {
      portfolioName = f.getStringValue();
    } else if (
      f.getField() === FieldProto.TRADE_DATE &&
      f.getOperator() === PositionFilterOperator.LESS_THAN_OR_EQUALS &&
      f.getFieldValuePacked()?.getTypeUrl() === LOCAL_DATE_URL &&
      tradeDate === null
    ) {
      tradeDate = iso(
        LocalDateProto.deserializeBinary(f.getFieldValuePacked()!.getValue_asU8())
      );
    } else {
      throw new MockError(
        status.INVALID_ARGUMENT,
        `Invalid filter: field ${f.getField()} operator ${f.getOperator()} is not supported by the mock (only PORTFOLIO_NAME EQUALS and TRADE_DATE LESS_THAN_OR_EQUALS, once each).`
      );
    }
  }
  if (portfolioName === null || tradeDate === null) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      "The mock needs a PORTFOLIO_NAME EQUALS and a TRADE_DATE LESS_THAN_OR_EQUALS filter."
    );
  }
  const measures = request.getMeasuresList().length
    ? request.getMeasuresList()
    : [MeasureProto.DIRECTED_QUANTITY];
  const ts = asOf.getTimestamp()!;
  return {
    positionType:
      request.getPositionType() || PositionTypeProto.TRANSACTION,
    positionView: request.getPositionView() || PositionViewProto.DEFAULT_VIEW,
    fields: [...new Set(request.getFieldsList())].sort((a, b) => a - b).join(","),
    measures: [...new Set(measures)].sort((a, b) => a - b).join(","),
    portfolioName,
    tradeDateOnOrBefore: tradeDate,
    asOf: `${ts.getSeconds()}.${ts.getNanos()}`,
  };
}

const sameSearch = (a: Asked, b: Asked) =>
  (Object.keys(a) as (keyof Asked)[]).every((k) => a[k] === b[k]);

/** The recorded search `request` asks for, or a MockError. */
export function findSearch(store: Store, request: QueryPositionRequestProtoT): RecordedSearch {
  const want = asked(request);
  const hit = store.searches.find((s) => sameSearch(asked(s.request), want));
  if (!hit) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      `Not recorded: ${JSON.stringify(want)}. The mock holds only the searches in data/index.json (${store.searches
        .map((s) => `${s.name} ${asked(s.request).tradeDateOnOrBefore}`)
        .join(", ")}).`
    );
  }
  return hit;
}

/** Position.Search: the recorded answer, chunked and stamped as the
 * service streams it. */
export function positionSearch(
  store: Store,
  request: QueryPositionRequestProtoT
): QueryPositionResponseProtoT[] {
  const search = findSearch(store, request);
  const response = (first: boolean) => {
    const r = QueryPositionResponseProto.deserializeBinary(search.header.serializeBinary());
    if (!first) r.clearErrorsOrWarnings();
    r.setPositionRequest(request);
    return r;
  };
  const out: QueryPositionResponseProtoT[] = [];
  for (let i = 0; i < search.positions.length; i += CHUNK_SIZE) {
    const r = response(i === 0);
    r.setPositionsList(search.positions.slice(i, i + CHUNK_SIZE));
    out.push(r);
  }
  if (out.length === 0 && search.header.hasErrorsOrWarnings()) out.push(response(true));
  return out;
}
