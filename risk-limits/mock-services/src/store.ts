/**
 * The in-memory store: data/ read once at startup. No database. Each line's
 * `proto` / `response` / `responses` (base64 of the binary messages, as the
 * live services returned them) is decoded with the @fintekkers/ledger-models
 * message classes; the line's other fields are a readable summary and are
 * not read here. Recordings are found by `key`, the SHA-256 of the request
 * bytes (keys.ts).
 *
 * data/index.json holds the one recorded Position.Search: the request the
 * page sent, the response stamp the service sent with it (no positions, no
 * echoed request) and the stream's chunk sizes. data/positions.jsonl holds
 * its positions in stream order.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { status } from "@grpc/grpc-js";
import {
  PositionProto,
  QueryPositionRequestProto,
  QueryPositionResponseProto,
  QueryPriceResponseProto,
  QuerySecurityResponseProto,
  ValuationResponseProto,
} from "../../shared/ledger";
import { requestKey } from "./keys";

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

/** A recorded live answer, or the live error. */
export type Replay<T> = { response: T } | { error: { code: status; details: string } };

export interface Store {
  positionSearch: {
    key: string;
    request: QueryPositionRequestProto;
    header: QueryPositionResponseProto;
    positions: PositionProto[];
    chunks: number[];
  };
  securities: Map<string, Replay<QuerySecurityResponseProto[]>>;
  prices: Map<string, Replay<QueryPriceResponseProto[]>>;
  valuations: Map<string, Replay<ValuationResponseProto>>;
}

/** Each JSON line of `file`. */
export function readLines(file: string): Record<string, any>[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

export const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

export function readIndex(dir = DATA_DIR): Record<string, any> {
  return JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
}

function replays<T>(file: string, decode: (line: Record<string, any>) => T): Map<string, Replay<T>> {
  const out = new Map<string, Replay<T>>();
  for (const l of readLines(file)) out.set(l.key, l.error ? { error: l.error } : { response: decode(l) });
  return out;
}

export function loadStore(dir = DATA_DIR): Store {
  const index = readIndex(dir);
  const ps = index.positionSearch;
  const request = QueryPositionRequestProto.deserializeBinary(bytes(ps.request));
  return {
    positionSearch: {
      key: requestKey(request),
      request,
      header: QueryPositionResponseProto.deserializeBinary(bytes(ps.responseHeader)),
      positions: readLines(join(dir, ps.file)).map((l) => PositionProto.deserializeBinary(bytes(l.proto))),
      chunks: ps.chunks,
    },
    securities: replays(join(dir, "securities.jsonl"), (l) =>
      (l.responses as string[]).map((b) => QuerySecurityResponseProto.deserializeBinary(bytes(b)))
    ),
    prices: replays(join(dir, "prices.jsonl"), (l) =>
      (l.responses as string[]).map((b) => QueryPriceResponseProto.deserializeBinary(bytes(b)))
    ),
    valuations: replays(join(dir, "valuation.jsonl"), (l) =>
      ValuationResponseProto.deserializeBinary(bytes(l.response))
    ),
  };
}
