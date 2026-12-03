/**
 * A compact fingerprint of a Security.Search or Price.Search answer: the
 * number of messages and rows, a SHA-256 over every row's bytes in order,
 * and (for prices) the warnings, `truncated` and `row_cap`. The recorder
 * stores the live answer's fingerprint for each search the page made
 * (data/transcript.jsonl); a test replays each request into the mock and
 * compares fingerprints, so the mock is checked against the live services
 * on the page's own requests without storing every answer twice.
 */
import { createHash } from "node:crypto";
import type { QueryPriceResponseProto, QuerySecurityResponseProto } from "../../shared/ledger";

function sha(rows: { serializeBinary(): Uint8Array }[]): string {
  const h = createHash("sha256");
  for (const r of rows) h.update(r.serializeBinary());
  return h.digest("hex");
}

export function securityDigest(responses: QuerySecurityResponseProto[]) {
  const rows = responses.flatMap((r) => r.getSecurityResponseList());
  return { messages: responses.length, rows: rows.length, sha256: sha(rows) };
}

export function priceDigest(responses: QueryPriceResponseProto[]) {
  const rows = responses.flatMap((r) => r.getPriceResponseList());
  return {
    messages: responses.length,
    rows: rows.length,
    sha256: sha(rows),
    warnings: responses.flatMap((r) =>
      (r.getErrorsOrWarnings()?.getWarningsList() ?? []).map((w) => w.getDetail()?.getMessageForUser() ?? "")
    ),
    errors: responses.flatMap((r) =>
      (r.getErrorsOrWarnings()?.getErrorsList() ?? []).map((w) => w.getDetail()?.getMessageForUser() ?? "")
    ),
    truncated: responses.some((r) => r.getTruncated()),
    rowCap: Math.max(0, ...responses.map((r) => r.getRowCap())),
  };
}
