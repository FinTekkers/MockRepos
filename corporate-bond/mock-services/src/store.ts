/**
 * The in-memory store: data/ read once at startup. No database. Each line's
 * `proto` / `response` (base64 of the binary message, as the live service
 * returned it) is decoded with the @fintekkers/ledger-models message
 * classes; the line's other fields are a readable summary and are not read
 * here (valuation.jsonl lines are found by `key`, the request's hash).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { status } from "@grpc/grpc-js";
import {
  SecurityProto,
  ValuationResponseProto,
  type SecurityProtoT,
} from "../../shared/ledger";

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

export interface Store {
  /** Every recorded SecurityProto, in recorded order. */
  securities: SecurityProtoT[];
  /** Each recorded valuation, by request key (keys.ts): the live response,
   * or the live error. */
  /** The calculator grid recorded beyond the page's own load
   * (data/index.json), for the "not in the mock recording" message. */
  grid: { from: string; to: string; step: string; tradeDate: string } | null;
  valuations: Map<
    string,
    | { response: InstanceType<typeof ValuationResponseProto> }
    | { error: { code: status; details: string } }
  >;
}

/** Each JSON line of `file`. */
export function readLines(file: string): Record<string, any>[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

export const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

export function loadStore(dir = DATA_DIR): Store {
  const securities = readLines(join(dir, "securities.jsonl")).map((l) =>
    SecurityProto.deserializeBinary(bytes(l.proto))
  );
  const valuations: Store["valuations"] = new Map();
  for (const l of readLines(join(dir, "valuation.jsonl"))) {
    valuations.set(
      l.key,
      l.error
        ? { error: l.error }
        : { response: ValuationResponseProto.deserializeBinary(bytes(l.response)) }
    );
  }
  let grid: Store["grid"] = null;
  try {
    grid = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")).calculatorGrid ?? null;
  } catch {
    grid = null;
  }
  return { securities, grid, valuations };
}
