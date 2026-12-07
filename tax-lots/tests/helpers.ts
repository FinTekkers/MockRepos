import { Dec } from "../src/money.js";
import { parseTransaction, loadBook, type Transaction } from "../src/transactions.js";

export const book = loadBook();
export const txns = book.transactions;
export const tx = (raw: Record<string, unknown>): Transaction => parseTransaction(raw);
export const d = (v: string | number) => new Dec(v);
/** Realized rows as compact tuples for readable expectations: [saleId, lotId, quantity, gain, term]. */
export const brief = (rows: { saleId: string; lotId: string; quantity: Dec; gain: Dec; term: string }[]) =>
  rows.map((r) => [r.saleId, r.lotId, r.quantity.toString(), r.gain.toFixed(2), r.term]);
