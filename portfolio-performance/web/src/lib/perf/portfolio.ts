// Validates data/portfolio.json (synthetic holdings and cash flows) into a
// Portfolio. The one validator: the server load and the tests both use it.
import type { Flow, Portfolio, Trade } from "./types";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TICKER = /^[A-Z][A-Z0-9.]{0,9}$/;

function date(v: unknown, field: string): string {
  if (typeof v !== "string" || !ISO.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new Error(`${field} must be a date as YYYY-MM-DD`);
  }
  if (new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) throw new Error(`${field} is not a real date: ${v}`);
  return v;
}

function num(v: unknown, field: string): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n === 0) throw new Error(`${field} must be a non-zero number`);
  return n;
}

function ticker(v: unknown, field: string): string {
  if (typeof v !== "string" || !TICKER.test(v)) throw new Error(`${field} must be an upper-case ticker`);
  return v;
}

export function parsePortfolio(raw: unknown): Portfolio {
  const o = (raw ?? {}) as Record<string, any>;
  const inception = date(o.inception, "inception");
  const benchmark = ticker(o.benchmark, "benchmark");
  if (!Array.isArray(o.flows) || !o.flows.length) throw new Error("flows must be a non-empty list");
  if (!Array.isArray(o.trades)) throw new Error("trades must be a list");
  const flows: Flow[] = o.flows.map((f: any, i: number) => ({
    date: date(f?.date, `flows[${i}].date`),
    amount: num(f?.amount, `flows[${i}].amount`),
    ...(typeof f?.note === "string" ? { note: f.note } : {}),
  }));
  const trades: Trade[] = o.trades.map((t: any, i: number) => ({
    date: date(t?.date, `trades[${i}].date`),
    ticker: ticker(t?.ticker, `trades[${i}].ticker`),
    quantity: num(t?.quantity, `trades[${i}].quantity`),
  }));
  for (const [i, x] of [...flows, ...trades].entries()) {
    if (x.date < inception) throw new Error(`entry ${i} on ${x.date} is before inception ${inception}`);
  }
  if (flows[0].date !== inception || flows[0].amount <= 0) {
    throw new Error("the first flow must be a deposit on the inception date");
  }
  const byDate = (a: { date: string }, b: { date: string }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return {
    name: String(o.name ?? "Portfolio"),
    currency: String(o.currency ?? "USD"),
    inception,
    benchmark,
    tickers: [...new Set(trades.map((t) => t.ticker))].sort(),
    flows: [...flows].sort(byDate),
    trades: [...trades].sort(byDate),
  };
}
