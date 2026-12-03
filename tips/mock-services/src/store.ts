/**
 * The in-memory store: data/ read once at startup. No database. Each line's
 * `proto` (base64 of the binary message, as the live service returned it)
 * is decoded with the @fintekkers/ledger-models message classes; the
 * line's other fields are a readable summary and are not read here
 * (valuation.jsonl lines are found by `key`, the request's hash).
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { status } from "@grpc/grpc-js";
import {
  PriceProto,
  SecurityProto,
  ValuationResponseProto,
  type PriceProtoT,
  type SecurityProtoT,
} from "../../shared/ledger";

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

export interface Store {
  /** Every recorded SecurityProto, in recorded order. */
  securities: SecurityProtoT[];
  /** Every recorded PriceProto. */
  prices: PriceProtoT[];
  /** Each recorded valuation, by request key (keys.ts): the live response,
   * or the live error. */
  valuations: Map<
    string,
    { response: ValuationResponseProto } | { error: { code: status; details: string } }
  >;
}

/** Each JSON line of `file`. */
export function readLines(file: string): Record<string, any>[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

export function loadStore(dir = DATA_DIR): Store {
  const securities = readLines(join(dir, "securities.jsonl")).map((l) =>
    SecurityProto.deserializeBinary(bytes(l.proto))
  );
  const prices: PriceProtoT[] = [];
  for (const file of readdirSync(join(dir, "prices")).sort()) {
    if (!file.endsWith(".jsonl")) continue;
    for (const l of readLines(join(dir, "prices", file))) {
      prices.push(PriceProto.deserializeBinary(bytes(l.proto)));
    }
  }
  const valuations: Store["valuations"] = new Map();
  for (const l of readLines(join(dir, "valuation.jsonl"))) {
    valuations.set(
      l.key,
      l.error
        ? { error: l.error }
        : { response: ValuationResponseProto.deserializeBinary(bytes(l.response)) }
    );
  }
  return { securities, prices, valuations };
}
