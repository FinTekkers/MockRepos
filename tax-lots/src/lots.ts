// The core: replay transactions into tax lots under a lot-relief method,
// book realized gains (short vs long term), value open lots, and flag wash
// sales. Plain functions over plain objects; the REST API (src/api.ts) only
// parses input and formats these results.
//
// Methods:
//   FIFO      oldest lot first
//   LIFO      newest lot first
//   HIFO      highest cost per share first (ties: oldest)
//   SPECIFIC  the lots the sale names (`lots` on the SELL); FIFO when it names none
//   AVERAGE   average cost: every share of the ticker carries the pool's average
//             cost; shares leave FIFO for the holding period (as for US
//             mutual-fund average cost)
import { addDays, isLongTerm } from "./dates.js";
import { TaxLotError } from "./errors.js";
import { allocate, cents, Dec, sum, ZERO } from "./money.js";
import type { LotPick, Transaction } from "./transactions.js";

export const METHODS = ["FIFO", "LIFO", "HIFO", "SPECIFIC", "AVERAGE"] as const;
export type Method = (typeof METHODS)[number];

export function parseMethod(value: unknown, fallback: Method = "FIFO"): Method {
  if (value === undefined || value === null || value === "") return fallback;
  const m = String(value).toUpperCase();
  if (!(METHODS as readonly string[]).includes(m)) {
    throw new TaxLotError(400, `method must be one of ${METHODS.join(", ")}`);
  }
  return m as Method;
}

/** An open lot: what is left of one buy. cost is the remaining total cost, in cents, fees included. */
export interface Lot {
  id: string;
  ticker: string;
  openDate: string;
  quantity: Dec;
  cost: Dec;
  /** File order of the buy: the tie-break for lots opened the same day. */
  seq: number;
}

/** One piece of a sale: some shares of one lot. */
export interface Realized {
  saleId: string;
  ticker: string;
  saleDate: string;
  lotId: string;
  openDate: string;
  quantity: Dec;
  proceeds: Dec;
  basis: Dec;
  gain: Dec;
  term: "short" | "long";
  /** The method actually applied: SPECIFIC falls back to FIFO when the sale names no lots. */
  selection: Method;
  washSale: boolean;
  /** Buys of the same ticker within 30 days either side of a loss sale (not the lots it sold). */
  washSaleBuys: string[];
}

export interface Replay {
  lots: Lot[];
  realized: Realized[];
}

const costPerShare = (l: Lot) => l.cost.div(l.quantity);

/** Lots in the order the method relieves them. Extend here: tax-aware orders (e.g. losses first, long term first). */
export function reliefOrder(method: Exclude<Method, "SPECIFIC">, lots: Lot[]): Lot[] {
  const byAge = (a: Lot, b: Lot) => (a.openDate < b.openDate ? -1 : a.openDate > b.openDate ? 1 : a.seq - b.seq);
  const copy = [...lots];
  if (method === "FIFO" || method === "AVERAGE") return copy.sort(byAge);
  if (method === "LIFO") return copy.sort((a, b) => byAge(b, a));
  return copy.sort((a, b) => costPerShare(b).comparedTo(costPerShare(a)) || byAge(a, b));
}

/** Which shares of which lots a sale takes: [lot, quantity] pairs. */
function pick(method: Method, held: Lot[], sale: Transaction): { selection: Method; pieces: [Lot, Dec][] } {
  const total = sum(held.map((l) => l.quantity));
  if (sale.quantity.gt(total)) {
    throw new TaxLotError(400, `${sale.id}: sells ${sale.quantity} ${sale.ticker} on ${sale.date} but only ${total} are held (short sales are not supported)`);
  }
  if (method === "SPECIFIC" && sale.lots) return { selection: "SPECIFIC", pieces: specificPieces(held, sale, sale.lots) };
  const selection = method === "SPECIFIC" ? "FIFO" : method;
  const pieces: [Lot, Dec][] = [];
  let left = sale.quantity;
  for (const lot of reliefOrder(selection as Exclude<Method, "SPECIFIC">, held)) {
    if (left.lte(0)) break;
    const q = Dec.min(left, lot.quantity);
    pieces.push([lot, q]);
    left = left.minus(q);
  }
  return { selection, pieces };
}

function specificPieces(held: Lot[], sale: Transaction, picks: LotPick[]): [Lot, Dec][] {
  const named = sum(picks.map((p) => p.quantity));
  if (!named.eq(sale.quantity)) {
    throw new TaxLotError(400, `${sale.id}: lots add up to ${named}, not the ${sale.quantity} sold`);
  }
  const taken = new Map<string, Dec>();
  return picks.map((p) => {
    const lot = held.find((l) => l.id === p.lot);
    if (!lot) throw new TaxLotError(400, `${sale.id}: no open ${sale.ticker} lot ${p.lot} on ${sale.date}`);
    const q = (taken.get(lot.id) ?? ZERO).plus(p.quantity);
    if (q.gt(lot.quantity)) throw new TaxLotError(400, `${sale.id}: lot ${p.lot} has only ${lot.quantity} open`);
    taken.set(lot.id, q);
    return [lot, p.quantity] as [Lot, Dec];
  });
}

/** Books one sale against the open lots (mutating them) and returns its realized pieces. */
function relieve(method: Method, lots: Lot[], sale: Transaction): Realized[] {
  const held = lots.filter((l) => l.ticker === sale.ticker && l.quantity.gt(0));
  const { selection, pieces } = pick(method, held, sale);

  const netProceeds = cents(sale.quantity.times(sale.price).minus(sale.fees));
  const proceeds = allocate(netProceeds, pieces.map(([, q]) => q));

  let bases: Dec[];
  if (method === "AVERAGE") {
    // Pool cost relieved at the average, then the rest re-spread so every
    // remaining share carries the same average cost.
    const poolQty = sum(held.map((l) => l.quantity));
    const poolCost = sum(held.map((l) => l.cost));
    const relieved = sale.quantity.eq(poolQty) ? poolCost : cents(poolCost.times(sale.quantity).div(poolQty));
    bases = allocate(relieved, pieces.map(([, q]) => q));
    pieces.forEach(([lot, q]) => (lot.quantity = lot.quantity.minus(q)));
    const rest = held.filter((l) => l.quantity.gt(0));
    allocate(poolCost.minus(relieved), rest.map((l) => l.quantity)).forEach((c, i) => (rest[i].cost = c));
  } else {
    bases = pieces.map(([lot, q]) => {
      const basis = q.eq(lot.quantity) ? lot.cost : cents(lot.cost.times(q).div(lot.quantity));
      lot.quantity = lot.quantity.minus(q);
      lot.cost = lot.cost.minus(basis);
      return basis;
    });
  }

  return pieces.map(([lot, q], i) => ({
    saleId: sale.id,
    ticker: sale.ticker,
    saleDate: sale.date,
    lotId: lot.id,
    openDate: lot.openDate,
    quantity: q,
    proceeds: proceeds[i],
    basis: bases[i],
    gain: proceeds[i].minus(bases[i]),
    term: isLongTerm(lot.openDate, sale.date) ? "long" : "short",
    selection,
    washSale: false,
    washSaleBuys: [],
  }));
}

/** Transactions in date order; same-day trades keep their file order. */
export function chronological(txns: Transaction[]): Transaction[] {
  return txns.map((t, i) => [t, i] as const).sort((a, b) => (a[0].date < b[0].date ? -1 : a[0].date > b[0].date ? 1 : a[1] - b[1])).map(([t]) => t);
}

/**
 * Replays the transactions (those on or before `until`, when given) under a
 * method. Returns the open lots (by ticker, then oldest first) and every
 * realized piece, wash sales flagged
 * against all the buys in `allBuysFrom` (default: the same transactions, so a
 * repurchase after `until` still counts).
 */
export function replay(txns: Transaction[], method: Method, opts: { until?: string; allBuysFrom?: Transaction[] } = {}): Replay {
  const lots: Lot[] = [];
  const realized: Realized[] = [];
  chronological(txns).forEach((t, seq) => {
    if (opts.until && t.date > opts.until) return;
    if (t.side === "BUY") {
      lots.push({ id: t.id, ticker: t.ticker, openDate: t.date, quantity: t.quantity, cost: cents(t.quantity.times(t.price).plus(t.fees)), seq });
    } else {
      realized.push(...relieve(method, lots, t));
    }
  });
  flagWashSales(realized, opts.allBuysFrom ?? txns);
  const open = lots.filter((l) => l.quantity.gt(0));
  open.sort((a, b) => (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : a.seq - b.seq));
  return { lots: open, realized };
}

/**
 * Simple wash-sale flag: a piece sold at a loss is flagged when the same
 * ticker was bought within 30 calendar days before or after the sale date,
 * not counting the lots that sale itself relieved.
 * Extend here: disallow the loss and add it to the replacement lot's basis
 * (and tack on its holding period), match only up to the replacement
 * quantity, and treat "substantially identical" securities.
 */
export function flagWashSales(realized: Realized[], txns: Transaction[]): void {
  const sold = new Map<string, Set<string>>();
  for (const r of realized) {
    if (!sold.has(r.saleId)) sold.set(r.saleId, new Set());
    sold.get(r.saleId)!.add(r.lotId);
  }
  for (const r of realized) {
    if (!r.gain.isNegative()) continue;
    const from = addDays(r.saleDate, -30);
    const to = addDays(r.saleDate, 30);
    const buys = txns.filter(
      (t) => t.side === "BUY" && t.ticker === r.ticker && t.date >= from && t.date <= to && !sold.get(r.saleId)!.has(t.id)
    );
    r.washSale = buys.length > 0;
    r.washSaleBuys = buys.map((t) => t.id);
  }
}

export interface GainTotals {
  proceeds: Dec;
  basis: Dec;
  gain: Dec;
}

export function totals(rows: Realized[]): { shortTerm: GainTotals; longTerm: GainTotals; total: GainTotals; washSaleFlags: number } {
  const t = (rs: Realized[]): GainTotals => ({
    proceeds: sum(rs.map((r) => r.proceeds)),
    basis: sum(rs.map((r) => r.basis)),
    gain: sum(rs.map((r) => r.gain)),
  });
  return {
    shortTerm: t(rows.filter((r) => r.term === "short")),
    longTerm: t(rows.filter((r) => r.term === "long")),
    total: t(rows),
    washSaleFlags: rows.filter((r) => r.washSale).length,
  };
}

export interface ValuedLot extends Lot {
  price: Dec;
  marketValue: Dec;
  unrealized: Dec;
  term: "short" | "long";
}

/** Open lots at prices on a date: market value, unrealized gain, and whether a sale that day would be long term. */
export function valueLots(lots: Lot[], prices: Record<string, Dec>, asOf: string): ValuedLot[] {
  return lots.map((l) => {
    const price = prices[l.ticker];
    if (!price) throw new TaxLotError(400, `no price for ${l.ticker}; pass price=${l.ticker}:<price>`);
    const marketValue = cents(l.quantity.times(price));
    return { ...l, price, marketValue, unrealized: marketValue.minus(l.cost), term: isLongTerm(l.openDate, asOf) ? "long" : "short" };
  });
}

export interface SaleRequest {
  ticker: string;
  quantity: Dec;
  price: Dec;
  date: string;
  fees: Dec;
  lots?: LotPick[];
}

export const SIMULATED_SALE_ID = "simulated";

/**
 * A what-if sale: replays the book up to and including `date`, then sells.
 * Nothing is saved. Wash sales look at every buy in the book, including ones
 * after the date.
 */
export function simulateSale(txns: Transaction[], method: Method, s: SaleRequest): Realized[] {
  if (method === "SPECIFIC" && !s.lots) throw new TaxLotError(400, "method SPECIFIC needs lots: [{ lot, quantity }]");
  const sale: Transaction = { id: SIMULATED_SALE_ID, side: "SELL", ...s };
  const { lots } = replay(txns, method, { until: s.date });
  const rows = relieve(method, lots, sale);
  flagWashSales(rows, txns);
  return rows;
}
