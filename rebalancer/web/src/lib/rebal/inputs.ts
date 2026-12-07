// Validates data/account.json and data/targets.json. The one validator: the
// server load and the tests both use it. Errors name the offending field.
import type { Account, BandKind, Settings } from "./types";

const TICKER = /^[A-Z][A-Z0-9.]{0,9}$/;

function ticker(v: unknown, field: string): string {
  if (typeof v !== "string" || !TICKER.test(v)) throw new Error(`${field} must be an upper-case ticker`);
  return v;
}

function number(v: unknown, field: string, min = 0): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min) throw new Error(`${field} must be a number ≥ ${min}`);
  return v;
}

export function parseAccount(raw: unknown): Account {
  const o = (raw ?? {}) as Record<string, any>;
  if (!Array.isArray(o.holdings)) throw new Error("holdings must be a list");
  const holdings = o.holdings.map((h: any, i: number) => {
    const quantity = number(h?.quantity, `holdings[${i}].quantity`);
    if (!Number.isInteger(quantity)) throw new Error(`holdings[${i}].quantity must be whole shares`);
    return { ticker: ticker(h?.ticker, `holdings[${i}].ticker`), quantity };
  });
  const seen = new Set<string>();
  for (const h of holdings) {
    if (seen.has(h.ticker)) throw new Error(`holdings list ${h.ticker} twice`);
    seen.add(h.ticker);
  }
  return {
    name: String(o.name ?? "Account"),
    currency: String(o.currency ?? "USD"),
    holdings,
    cash: number(o.cash, "cash"),
    note: String(o._note ?? ""),
  };
}

export function parseSettings(raw: unknown): Settings {
  const o = (raw ?? {}) as Record<string, any>;
  if (!o.targets || typeof o.targets !== "object") throw new Error("targets must be an object of ticker → weight");
  const targets: Record<string, number> = {};
  for (const [t, w] of Object.entries(o.targets)) targets[ticker(t, `targets key ${t}`)] = number(w, `targets.${t}`);
  const total = Object.values(targets).reduce((a, b) => a + b, 0);
  if (Math.abs(total - 1) > 1e-9) throw new Error(`targets must sum to 1 (they sum to ${total})`);
  const kind = o.band?.kind as BandKind;
  if (kind !== "absolute" && kind !== "relative") throw new Error('band.kind must be "absolute" or "relative"');
  const cashBuffer = number(o.cashBuffer ?? 0, "cashBuffer");
  if (cashBuffer >= 1) throw new Error("cashBuffer must be below 1");
  return {
    targets,
    band: { kind, value: number(o.band?.value, "band.value") },
    cashBuffer,
    minTrade: number(o.minTrade ?? 0, "minTrade"),
  };
}
