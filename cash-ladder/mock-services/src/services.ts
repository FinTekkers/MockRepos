/**
 * The two RPCs the page calls, as pure functions over the Store: a request
 * message in, the response message(s) out, or a MockError. Messages are the
 * @fintekkers/ledger-models classes. server.ts wires these to grpc-js with
 * the package's service definitions; every other RPC on those services is
 * left out, so grpc-js answers UNIMPLEMENTED. Tests call these functions
 * in-process, with no socket.
 *
 * Both are replays: the mock does not aggregate or search anything. It
 * answers each request recorded from the live services (scripts/record.ts
 * ran the page's own load through a recording proxy) with the live answer,
 * matched on the request's exact bytes (keys.ts), and rejects anything
 * else, naming what was asked:
 * - Position.Search (ledger-service): the one recorded search; positions in
 *   the recorded chunks (ledger-service sends at most 1,000 a response),
 *   each response echoing the request, the response stamp's warnings on
 *   the first only. Anything else: INVALID_ARGUMENT.
 * - Security.Search (ledger-service): the recorded responses. Anything
 *   else: INVALID_ARGUMENT.
 * (Adapted from risk-limits/: no Price.Search or Valuation.RunValuation.)
 */
import { status } from "@grpc/grpc-js";
import {
  FieldProto,
  QueryPositionResponseProto,
  UUID,
  UUIDProto,
  type PositionFilterProto,
  type QueryPositionRequestProto,
  type QuerySecurityRequestProto,
  type QuerySecurityResponseProto,
} from "../../shared/ledger";
import { requestKey } from "./keys";
import type { Replay, Store } from "./store";

export class MockError extends Error {
  constructor(public code: status, message: string) {
    super(message);
  }
}

function answer<T>(recorded: Replay<T> | undefined, notRecorded: () => MockError): T {
  if (!recorded) throw notRecorded();
  if ("error" in recorded) throw new MockError(recorded.error.code, recorded.error.details);
  return recorded.response;
}

/** The SECURITY_ID a Security search filters on, for messages. */
function securityIdOf(filter: PositionFilterProto | undefined): string {
  const f = filter?.getFiltersList().find((e) => e.getField() === FieldProto.SECURITY_ID);
  const packed = f?.getFieldValuePacked()?.getValue_asU8();
  if (!packed) return "none";
  try {
    return UUID.fromUUIDProto(UUIDProto.deserializeBinary(packed))?.toString() ?? "none";
  } catch {
    return "unreadable";
  }
}

export function positionSearch(store: Store, request: QueryPositionRequestProto): QueryPositionResponseProto[] {
  const s = store.positionSearch;
  if (requestKey(request) !== s.key) {
    throw new MockError(
      status.INVALID_ARGUMENT,
      `Not recorded: the mock holds one Position.Search (data/index.json), and this request differs from it (asked for ${JSON.stringify(
        request.toObject().filterFields?.filtersList?.map((f) => f.stringValue || f.field)
      )}).`
    );
  }
  const out: QueryPositionResponseProto[] = [];
  let at = 0;
  s.chunks.forEach((size, i) => {
    const r = QueryPositionResponseProto.deserializeBinary(s.header.serializeBinary());
    if (i > 0) r.clearErrorsOrWarnings();
    r.setPositionRequest(request);
    r.setPositionsList(s.positions.slice(at, at + size));
    at += size;
    out.push(r);
  });
  return out;
}

export function securitySearch(store: Store, request: QuerySecurityRequestProto): QuerySecurityResponseProto[] {
  return answer(store.securities.get(requestKey(request)), () =>
    new MockError(
      status.INVALID_ARGUMENT,
      `Not recorded: Security.Search for security ${securityIdOf(request.getSearchSecurityInput())} at this as_of is not in data/securities.jsonl.gz.`
    )
  );
}
