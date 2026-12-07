/**
 * Revaluation to USD and P&L attribution between two dates.
 *
 * For one position with local market value L (quantity × local price, in
 * its own currency) and FX rate X (USD per unit of that currency):
 *
 *   MV_usd = L × X
 *
 * Between date 0 and date 1, with the quantity held constant:
 *
 *   ΔMV = L1·X1 − L0·X0
 *       = (L1 − L0)·X0          local (price) effect, at the old rate
 *       + L0·(X1 − X0)          FX effect, on the old local value
 *       + (L1 − L0)·(X1 − X0)   cross term (price move × FX move)
 *
 * The three parts sum to ΔMV exactly. Cash has L1 = L0, so it is all FX
 * effect; USD has X1 = X0 = 1, so it is all local effect.
 *
 * Extend here: trades and cash flows between the dates (split ΔMV into
 * flows and P&L first), income (coupons, dividends) as its own column,
 * a different split convention (e.g. folding the cross term into FX, as
 * some systems do: FX = L1·(X1 − X0)), or daily-linked attribution over a
 * range (sum each day's split) so the cross term shrinks.
 */
import { describeFix, fxOn, type FxFix } from "./fx";
import type { Book, Currency, LocalPrices, PairHistory, Position } from "./types";
import { CURRENCIES } from "./types";

/** The local price of `position` on `date` (on or before it); cash is 1. */
export function localPriceOn(
  position: Position,
  prices: LocalPrices,
  date: string
): { price: number; date: string } | null {
  if (position.kind === "cash") return { price: 1, date };
  const series = prices.prices[position.id];
  if (!series) return null;
  let found = -1;
  for (let i = 0; i < prices.dates.length && prices.dates[i] <= date; i++) found = i;
  return found < 0 ? null : { price: series[found], date: prices.dates[found] };
}

/** One position revalued on one date. */
export interface Valuation {
  position: Position;
  localPrice: number;
  /** quantity × local price, in the position's currency. */
  localValue: number;
  fx: FxFix;
  /** localValue × USD per unit. */
  usdValue: number;
  /** Dates actually used (a price or close from before the asked date). */
  priceDate: string;
}

export function valuePosition(
  position: Position,
  prices: LocalPrices,
  pairs: PairHistory[],
  date: string
): Valuation {
  const lp = localPriceOn(position, prices, date);
  if (!lp) throw new Error(`No local price for ${position.id} on or before ${date}`);
  const fx = fxOn(pairs, position.currency, date);
  const localValue = position.quantity * lp.price;
  return {
    position,
    localPrice: lp.price,
    localValue,
    fx,
    usdValue: localValue * fx.usdPerUnit,
    priceDate: lp.date,
  };
}

/** The local / FX / cross split for one position (or a sum of them). */
export interface Split {
  mv0: number;
  mv1: number;
  local: number;
  fx: number;
  cross: number;
  /** mv1 − mv0 = local + fx + cross. */
  total: number;
}

/** The split for a local value L and rate X going from (L0, X0) to (L1, X1). */
export function split(L0: number, X0: number, L1: number, X1: number): Split {
  const dL = L1 - L0;
  const dX = X1 - X0;
  return {
    mv0: L0 * X0,
    mv1: L1 * X1,
    local: dL * X0,
    fx: L0 * dX,
    cross: dL * dX,
    total: L1 * X1 - L0 * X0,
  };
}

const ZERO: Split = { mv0: 0, mv1: 0, local: 0, fx: 0, cross: 0, total: 0 };

export function addSplits(a: Split, b: Split): Split {
  return {
    mv0: a.mv0 + b.mv0,
    mv1: a.mv1 + b.mv1,
    local: a.local + b.local,
    fx: a.fx + b.fx,
    cross: a.cross + b.cross,
    total: a.total + b.total,
  };
}

export interface PositionAttribution extends Split {
  position: Position;
  v0: Valuation;
  v1: Valuation;
}

export interface CurrencyAttribution extends Split {
  currency: Currency;
  /** The FX fixes used at each date (USD: 1). */
  fx0: FxFix;
  fx1: FxFix;
  /** Local value of the currency's holdings at each date. */
  local0: number;
  local1: number;
  /** FX move in percent: (X1 / X0 − 1) × 100, the USD view of the currency. */
  fxChangePct: number;
}

export interface Attribution {
  from: string;
  to: string;
  positions: PositionAttribution[];
  byCurrency: CurrencyAttribution[];
  total: Split;
  /** Things to flag, e.g. a stale close. */
  notes: string[];
}

/** Revalue the book on `from` and `to` and split the change, by position
 * and by currency (in CURRENCIES order, currencies with no holding left
 * out). `from` may be after `to`: the split is then of the reverse move. */
export function attribute(
  book: Book,
  prices: LocalPrices,
  pairs: PairHistory[],
  from: string,
  to: string
): Attribution {
  const positions = book.positions.map((position): PositionAttribution => {
    const v0 = valuePosition(position, prices, pairs, from);
    const v1 = valuePosition(position, prices, pairs, to);
    return {
      position,
      v0,
      v1,
      ...split(v0.localValue, v0.fx.usdPerUnit, v1.localValue, v1.fx.usdPerUnit),
    };
  });

  const byCurrency: CurrencyAttribution[] = [];
  for (const currency of CURRENCIES) {
    const rows = positions.filter((p) => p.position.currency === currency);
    if (!rows.length) continue;
    const fx0 = rows[0].v0.fx;
    const fx1 = rows[0].v1.fx;
    byCurrency.push({
      currency,
      fx0,
      fx1,
      local0: rows.reduce((s, r) => s + r.v0.localValue, 0),
      local1: rows.reduce((s, r) => s + r.v1.localValue, 0),
      fxChangePct: (fx1.usdPerUnit / fx0.usdPerUnit - 1) * 100,
      ...rows.reduce<Split>((s, r) => addSplits(s, r), ZERO),
    });
  }

  const notes: string[] = [];
  const seen = new Set<string>();
  for (const p of positions) {
    for (const [v, asked] of [
      [p.v0, from],
      [p.v1, to],
    ] as const) {
      if (v.fx.pair && v.fx.date !== asked) {
        const key = `${v.fx.pair}|${asked}`;
        if (!seen.has(key)) {
          seen.add(key);
          notes.push(`${v.fx.pair}: no close on ${asked}; using ${v.fx.date}.`);
        }
      }
    }
  }

  return {
    from,
    to,
    positions,
    byCurrency,
    total: positions.reduce<Split>((s, r) => addSplits(s, r), ZERO),
    notes,
  };
}

export { describeFix };
