// Transactions: the one validator (parseTransaction) for data/transactions.json
// and the replay in src/lots.ts. Amounts are decimal strings, dates
// "YYYY-MM-DD". Extend here: load from ledger-service (Transaction.Search)
// instead of a JSON file.
import { readFileSync } from "node:fs";
import { TransactionTypeProto } from "../shared/ledger.js";
import { parseDate } from "./dates.js";
import { TaxLotError } from "./errors.js";
import { Dec, parseDecimal, ZERO } from "./money.js";

export type Side = "BUY" | "SELL";

/** A lot chosen by hand for a specific-lot sale: the buy's id and how many shares. */
export interface LotPick {
  lot: string;
  quantity: Dec;
}

export interface Transaction {
  id: string;
  date: string;
  ticker: string;
  side: Side;
  quantity: Dec;
  price: Dec;
  /** Commission: added to a buy's cost, taken off a sale's proceeds. */
  fees: Dec;
  /** Specific-lot instructions for a sale (used by method SPECIFIC). */
  lots?: LotPick[];
}

export interface Book {
  account: string;
  marks: { date: string; prices: Record<string, Dec> };
  transactions: Transaction[];
}

const TICKER = /^[A-Z][A-Z0-9.]{0,9}$/;

export function parseTicker(value: unknown, field = "ticker"): string {
  if (typeof value !== "string" || !TICKER.test(value)) {
    throw new TaxLotError(400, `${field} must be an upper-case ticker such as AAPL`);
  }
  return value;
}

export function parseLotPicks(value: unknown, field = "lots"): LotPick[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    throw new TaxLotError(400, `${field} must be a non-empty list of { lot, quantity }`);
  }
  return value.map((p, i) => {
    const o = (p ?? {}) as Record<string, unknown>;
    if (typeof o.lot !== "string" || o.lot === "") throw new TaxLotError(400, `${field}[${i}].lot must be a buy id`);
    return { lot: o.lot, quantity: parseDecimal(o.quantity, `${field}[${i}].quantity`, { positive: true }) };
  });
}

export function parseTransaction(raw: unknown): Transaction {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (typeof o.id !== "string" || o.id === "") throw new TaxLotError(400, "id is required");
  const side = o.side;
  if (side !== "BUY" && side !== "SELL") {
    throw new TaxLotError(400, `side must be BUY or SELL (TransactionTypeProto ${Object.keys(TransactionTypeProto).join("/")} has more; this starter handles only these two)`);
  }
  const t: Transaction = {
    id: o.id,
    date: parseDate(o.date, "date"),
    ticker: parseTicker(o.ticker),
    side,
    quantity: parseDecimal(o.quantity, "quantity", { positive: true }),
    price: parseDecimal(o.price, "price", { positive: true }),
    fees: o.fees === undefined ? ZERO : parseDecimal(o.fees, "fees", { min0: true }),
  };
  const lots = parseLotPicks(o.lots);
  if (lots) {
    if (side !== "SELL") throw new TaxLotError(400, "lots is only for a SELL");
    t.lots = lots;
  }
  return t;
}

export const DEFAULT_TRANSACTIONS_FILE = new URL("../data/transactions.json", import.meta.url);

export function loadBook(file: string | URL = DEFAULT_TRANSACTIONS_FILE): Book {
  const doc = JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;
  if (!Array.isArray(doc.transactions)) throw new Error(`${file}: expected { "transactions": [...] }`);
  const seen = new Set<string>();
  const transactions = doc.transactions.map((raw: unknown, i: number) => {
    let t: Transaction;
    try {
      t = parseTransaction(raw);
    } catch (e) {
      if (e instanceof TaxLotError) throw new Error(`${file}: transactions[${i}]: ${e.message}`);
      throw e;
    }
    if (seen.has(t.id)) throw new Error(`${file}: duplicate transaction id ${t.id}`);
    seen.add(t.id);
    return t;
  });
  const prices: Record<string, Dec> = {};
  for (const [k, v] of Object.entries(doc.marks?.prices ?? {})) {
    if (k.startsWith("_")) continue;
    prices[parseTicker(k, "marks ticker")] = parseDecimal(v, `marks.prices.${k}`, { positive: true });
  }
  return {
    account: String(doc.account ?? ""),
    marks: { date: parseDate(doc.marks?.date, "marks.date"), prices },
    transactions,
  };
}
