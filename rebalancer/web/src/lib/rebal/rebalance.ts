/**
 * The rebalancer starter's core: plain functions, no I/O. The page calls
 * pricesOn, snapshot, needsRebalance and proposeTrades; each is exported
 * and tested on its own.
 *
 * Conventions (see the README):
 * - Weights are fractions of the whole account (holdings + cash).
 * - Target weights are fractions of the invested part: with a cash buffer b,
 *   asset i's effective target is target_i × (1 − b) and cash's is b.
 * - Drift = current weight − effective target. A band is breached when
 *   |drift| > band (absolute, in weight points) or |drift| / target > band
 *   (relative). A holding with no target is a breach as soon as it is held.
 * - Trades are whole shares at the as-of close, with no costs or taxes, so
 *   the account's total value does not change.
 *
 * Extend here: rebalancing only back to the band edge (or only the breached
 * assets) instead of to target; fractional shares or lot sizes; commissions,
 * spreads and tax-aware selling (pick lots with tax-lots/); withdrawals in
 * cash-flow mode (sell the most overweight first); several accounts or
 * asset-location rules; a drift history over time; and an order file
 * (FIX NewOrderSingle, see fix-parser/) for the proposed trades.
 */
import type { Band, Close, Holding, Settings } from "./types";

// ---------------------------------------------------------------- prices

/** Each ticker's last close on or before `date` (YYYY-MM-DD); a ticker
 * with none is left out. */
export function pricesOn(closes: Record<string, Close[]>, date: string): Record<string, { date: string; close: number }> {
  const out: Record<string, { date: string; close: number }> = {};
  for (const [ticker, list] of Object.entries(closes)) {
    let found: Close | undefined;
    for (const c of list) {
      if (c.date > date) break;
      found = c;
    }
    if (found) out[ticker] = { date: found.date, close: found.close };
  }
  return out;
}

/** The month-end dates (last close in each month) plus the last date, for
 * the page's as-of picker, newest first. */
export function monthEnds(dates: string[]): string[] {
  const sorted = [...new Set(dates)].sort();
  const out = sorted.filter((d, i) => i === sorted.length - 1 || sorted[i + 1].slice(0, 7) !== d.slice(0, 7));
  return out.reverse();
}

// ---------------------------------------------------------------- drift

export interface Row {
  ticker: string;
  quantity: number;
  price: number;
  value: number;
  weight: number;
  /** Effective target weight (of the whole account). */
  target: number;
  drift: number;
  /** drift / target; ±Infinity for a holding with no target. */
  relDrift: number;
  breach: boolean;
}

export interface Snapshot {
  rows: Row[];
  cash: number;
  cashWeight: number;
  cashTarget: number;
  total: number;
}

/** Is a drift outside the band? */
export function breaches(drift: number, target: number, band: Band): boolean {
  if (band.kind === "absolute") return Math.abs(drift) > band.value + 1e-12;
  if (target === 0) return drift > 1e-12;
  return Math.abs(drift) / target > band.value + 1e-12;
}

/** Tickers in target order, then any held ticker with no target. */
export function tickersOf(holdings: Holding[], targets: Record<string, number>): string[] {
  const out = Object.keys(targets);
  for (const h of holdings) if (!out.includes(h.ticker)) out.push(h.ticker);
  return out;
}

/** Values, weights and drift of `holdings` + `cash` at `prices`. */
export function snapshot(
  holdings: Holding[],
  cash: number,
  prices: Record<string, number>,
  settings: Pick<Settings, "targets" | "band" | "cashBuffer">
): Snapshot {
  const tickers = tickersOf(holdings, settings.targets);
  const qty = (t: string) => holdings.find((h) => h.ticker === t)?.quantity ?? 0;
  for (const t of tickers) {
    if (!(prices[t] > 0)) throw new Error(`no price for ${t}`);
  }
  const total = tickers.reduce((s, t) => s + qty(t) * prices[t], cash);
  if (!(total > 0)) throw new Error("the account is worth nothing");
  const rows = tickers.map((ticker): Row => {
    const quantity = qty(ticker);
    const price = prices[ticker];
    const value = quantity * price;
    const weight = value / total;
    const target = (settings.targets[ticker] ?? 0) * (1 - settings.cashBuffer);
    const drift = weight - target;
    return {
      ticker,
      quantity,
      price,
      value,
      weight,
      target,
      drift,
      relDrift: target > 0 ? drift / target : drift > 0 ? Infinity : 0,
      breach: breaches(drift, target, settings.band),
    };
  });
  return { rows, cash, cashWeight: cash / total, cashTarget: settings.cashBuffer, total };
}

/** True when any asset is outside its band. */
export const needsRebalance = (s: Snapshot): boolean => s.rows.some((r) => r.breach);

// ---------------------------------------------------------------- trades

export type Mode = "full" | "cashflow";

export interface Trade {
  ticker: string;
  side: "BUY" | "SELL";
  shares: number;
  price: number;
  /** shares × price, positive for both sides. */
  value: number;
}

export interface Proposal {
  trades: Trade[];
  /** Trades dropped as smaller than the minimum trade size. */
  skipped: Trade[];
  after: Snapshot;
  /** Σ |trade value| / total value. */
  turnover: number;
}

const tradeOf = (ticker: string, delta: number, price: number): Trade => ({
  ticker,
  side: delta > 0 ? "BUY" : "SELL",
  shares: Math.abs(delta),
  price,
  value: Math.abs(delta) * price,
});

/**
 * The trade list for `mode`:
 *
 * - **full**: every asset back to its effective target. Shares to trade are
 *   (target value − value) / price, sells rounded to the nearest share and
 *   buys rounded down. Trades under `minTrade` are dropped. If the buys then
 *   leave less cash than the buffer, buys are cut one share at a time, from
 *   the asset furthest above its target value, until the buffer is met.
 * - **cashflow**: no sells. The cash above the buffer goes to the
 *   underweight assets, each in proportion to its shortfall from target
 *   value (all of it when the cash covers every shortfall), rounded down to
 *   whole shares. Leftover cash then buys one share at a time of the asset
 *   with the largest remaining shortfall whose price fits. Buys under
 *   `minTrade` are dropped.
 */
export function proposeTrades(
  holdings: Holding[],
  cash: number,
  prices: Record<string, number>,
  settings: Settings,
  mode: Mode = "full"
): Proposal {
  const before = snapshot(holdings, cash, prices, settings);
  const V = before.total;
  const bufferCash = settings.cashBuffer * V;
  const rows = before.rows;
  const desired = rows.map((r) => r.target * V);
  const delta = rows.map(() => 0);
  const valueAfter = (i: number) => (rows[i].quantity + delta[i]) * rows[i].price;
  const spent = () => rows.reduce((s, r, i) => s + delta[i] * r.price, 0);
  const skipped: Trade[] = [];
  const dropSmall = () => {
    rows.forEach((r, i) => {
      if (delta[i] !== 0 && Math.abs(delta[i]) * r.price < settings.minTrade) {
        skipped.push(tradeOf(r.ticker, delta[i], r.price));
        delta[i] = 0;
      }
    });
  };

  if (mode === "full") {
    rows.forEach((r, i) => {
      const raw = (desired[i] - r.value) / r.price;
      delta[i] = raw < 0 ? -Math.min(Math.round(-raw), r.quantity) : Math.floor(raw + 1e-9);
    });
    dropSmall();
    while (cash - spent() < bufferCash - 1e-9) {
      let pick = -1;
      rows.forEach((_, i) => {
        if (delta[i] > 0 && (pick < 0 || valueAfter(i) - desired[i] > valueAfter(pick) - desired[pick])) pick = i;
      });
      if (pick < 0) break;
      delta[pick] -= 1;
      if (delta[pick] > 0 && delta[pick] * rows[pick].price < settings.minTrade) {
        skipped.push(tradeOf(rows[pick].ticker, delta[pick], rows[pick].price));
        delta[pick] = 0;
      }
    }
  } else {
    const available = cash - bufferCash;
    if (available > 0) {
      const shortfall = rows.map((r, i) => Math.max(0, desired[i] - r.value));
      const S = shortfall.reduce((a, b) => a + b, 0);
      const scale = S > available ? available / S : 1;
      rows.forEach((r, i) => (delta[i] = Math.floor((shortfall[i] * scale) / r.price + 1e-9)));
      for (;;) {
        const left = available - spent();
        let pick = -1;
        rows.forEach((r, i) => {
          const gap = desired[i] - valueAfter(i);
          if (gap > 0 && r.price <= left + 1e-9 && (pick < 0 || gap > desired[pick] - valueAfter(pick))) pick = i;
        });
        if (pick < 0) break;
        delta[pick] += 1;
      }
      dropSmall();
    }
  }

  const trades = rows.flatMap((r, i) => (delta[i] !== 0 ? [tradeOf(r.ticker, delta[i], r.price)] : []));
  const newHoldings = rows.map((r, i) => ({ ticker: r.ticker, quantity: r.quantity + delta[i] }));
  const after = snapshot(newHoldings, cash - spent(), prices, settings);
  return { trades, skipped, after, turnover: trades.reduce((s, t) => s + t.value, 0) / V };
}
