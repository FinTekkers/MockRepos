/**
 * The in-memory store: data/ read once at startup, plus the book the page
 * writes to. No database. Each line's `proto` (base64 of the binary
 * message, as the live services returned it) is decoded with the
 * @fintekkers/ledger-models message classes; the line's other fields are a
 * readable summary and are not read here (mock-services/test checks they
 * match `proto`).
 *
 * - securities: data/securities.jsonl, the recorded Security.Search answers.
 * - prices: data/prices.jsonl, each security's latest recorded price.
 * - portfolios: data/portfolios.jsonl, the recorded Portfolio.Search answer.
 * - transactions: empty at start; Transaction.CreateOrUpdate appends. Lost
 *   when the mock stops (it is a mock ledger, not a database).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PortfolioProto, PriceProto, SecurityProto, type TransactionProto } from "../../shared/ledger";

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

export interface Store {
  securities: SecurityProto[];
  prices: PriceProto[];
  portfolios: PortfolioProto[];
  /** The book, in booking order. */
  transactions: TransactionProto[];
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
  return {
    securities: readLines(join(dir, "securities.jsonl")).map((l) => SecurityProto.deserializeBinary(bytes(l.proto))),
    prices: readLines(join(dir, "prices.jsonl")).map((l) => PriceProto.deserializeBinary(bytes(l.proto))),
    portfolios: readLines(join(dir, "portfolios.jsonl")).map((l) => PortfolioProto.deserializeBinary(bytes(l.proto))),
    transactions: [],
  };
}
