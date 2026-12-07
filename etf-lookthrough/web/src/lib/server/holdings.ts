/**
 * SPY's published holdings, read from data/spy-holdings.json on the server.
 *
 * FinTekkers has no holdings RPC yet, so these are NOT served by the mock
 * gRPC server: the web app reads the local file directly. The file comes
 * from SSGA's daily holdings files (scripts/convert_holdings.py). Weights
 * are published percentages, converted to fractions here. Sectors in the
 * file are ILLUSTRATIVE (hand-assigned; SSGA's Sector column is blank).
 *
 * Extend here: once a holdings RPC exists, replace this with a gRPC read
 * like closes.ts and serve the file from mock-services instead.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Snapshot } from "$lib/lookthrough/types";

export const HOLDINGS_FILE =
  process.env.HOLDINGS_FILE ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data", "spy-holdings.json");

interface HoldingsFile {
  fund: string;
  names: Record<string, { name: string; cusip: string; sector: string }>;
  snapshots: { asOf: string; weightSum: number; holdings: [string, number, number][] }[];
}

export interface FundHoldings {
  snapshots: Snapshot[];
  /** Published weights' sum per snapshot, in percent (SPY's is ~99.9). */
  weightSums: number[];
}

/** Every snapshot in `file`, oldest first. */
export function readHoldings(file = HOLDINGS_FILE): FundHoldings {
  const raw = JSON.parse(readFileSync(file, "utf8")) as HoldingsFile;
  const snaps = [...raw.snapshots].sort((a, b) => a.asOf.localeCompare(b.asOf));
  return {
    snapshots: snaps.map((s) => ({
      fund: raw.fund,
      asOf: s.asOf,
      holdings: s.holdings.map(([ticker, weightPct, shares]) => {
        const n = raw.names[ticker];
        if (!n) throw new Error(`${file}: no name for ${ticker}`);
        return { ticker, name: n.name, sector: n.sector, weight: weightPct / 100, shares };
      }),
    })),
    weightSums: snaps.map((s) => s.weightSum),
  };
}
