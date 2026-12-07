/**
 * The in-memory store: data/ read once at startup. No database. Each line's
 * `proto` / `responses` (base64 of the binary messages, as the live
 * services returned them) is decoded with the @fintekkers/ledger-models
 * message classes; the line's other fields are a readable summary and are
 * not read here. Security.Search recordings are found by `key`, the SHA-256
 * of the request bytes (keys.ts).
 *
 * data/index.json holds the one recorded Position.Search: the request the
 * page sent, the response stamp the service sent with it (its warnings, no
 * positions, no echoed request) and the stream's chunk sizes.
 * data/positions.jsonl holds its positions in stream order.
 * data/securities.jsonl.gz is gzipped (it is the largest file).
 * (Adapted from risk-limits/: no prices or valuations.)
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import type { status } from "@grpc/grpc-js";
import {
  PositionProto,
  QueryPositionRequestProto,
  QueryPositionResponseProto,
  QuerySecurityResponseProto,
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
}

/** Each JSON line of `file` (gunzipped first when it ends in .gz). */
export function readLines(file: string): Record<string, any>[] {
  const raw = readFileSync(file);
  return (file.endsWith(".gz") ? gunzipSync(raw) : raw)
    .toString("utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

export const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

export function readIndex(dir = DATA_DIR): Record<string, any> {
  return JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
}

export const SECURITIES_FILE = "securities.jsonl.gz";

export function loadStore(dir = DATA_DIR): Store {
  const index = readIndex(dir);
  const ps = index.positionSearch;
  const request = QueryPositionRequestProto.deserializeBinary(bytes(ps.request));
  const securities = new Map<string, Replay<QuerySecurityResponseProto[]>>();
  for (const l of readLines(join(dir, SECURITIES_FILE))) {
    securities.set(
      l.key,
      l.error
        ? { error: l.error }
        : { response: (l.responses as string[]).map((b) => QuerySecurityResponseProto.deserializeBinary(bytes(b))) }
    );
  }
  return {
    positionSearch: {
      key: requestKey(request),
      request,
      header: QueryPositionResponseProto.deserializeBinary(bytes(ps.responseHeader)),
      positions: readLines(join(dir, ps.file)).map((l) => PositionProto.deserializeBinary(bytes(l.proto))),
      chunks: ps.chunks,
    },
    securities,
  };
}
