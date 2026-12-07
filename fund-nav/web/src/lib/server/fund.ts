/**
 * Loads the fund, the synthetic orders and the recorded closes from data/.
 * Lives under src/lib/server/ so SvelteKit refuses any client import of it.
 * There is no gRPC in this starter: each close is decoded from the recorded
 * PriceProto in data/prices/<id>.jsonl (shared/ledger.ts), and the readable
 * "price" field next to it must agree, or the series is reported as an
 * error instead of being used.
 *
 *   FUND_DATA_DIR  data folder (default <project>/data; scripts/dev.mjs sets it)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeClose } from "../../../../shared/ledger";
import type { Close, Closes, FundPageData, FundSpec, Order } from "$lib/nav/types";

export const DEFAULT_DATA_DIR = fileURLToPath(new URL("../../../../data", import.meta.url));

const readJson = (dir: string, file: string): any => JSON.parse(readFileSync(join(dir, file), "utf8"));

/** Every close in one JSON Lines file, decoded from its PriceProto, oldest first. */
export function readCloses(file: string): Close[] {
  const out: Close[] = [];
  readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .forEach((line, i) => {
      const row = JSON.parse(line) as { asOf: string; price: string | null; proto: string };
      const c = decodeClose(row.proto);
      if (row.price !== null && (c.price !== row.price || c.date !== row.asOf.slice(0, 10))) {
        throw new Error(`${file} line ${i + 1}: proto ${c.date} ${c.price} disagrees with ${row.asOf} ${row.price}`);
      }
      out.push(c);
    });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function loadFund(dir = process.env.FUND_DATA_DIR ?? DEFAULT_DATA_DIR): FundPageData {
  const fund = readJson(dir, "fund.json") as FundSpec;
  const orders = (readJson(dir, "orders.json") as { orders: Order[] }).orders;
  const closes: Closes = {};
  const errors: string[] = [];
  for (const h of fund.holdings) {
    try {
      closes[h.id] = readCloses(join(dir, "prices", `${h.id}.jsonl`));
    } catch (e) {
      errors.push(`${h.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { fund, orders, closes, errors };
}
