/**
 * The settlement tracker's core logic, as plain functions with no I/O or
 * SvelteKit: expected settle dates, each trade's status, fail ageing,
 * the penalty estimate, the summary tiles, the ageing table, today's
 * settlements and the trade-list filter. The server load
 * (src/lib/server/tracker-page.ts) calls these; tests call them directly.
 *
 * Status, as of a date (the "as of" in data/trades.json):
 * - SETTLED: settled on or before the as-of date;
 * - FAILED: not settled, and the expected settle date is before the as-of
 *   date (a trade due today is not failing yet: it can still settle today);
 * - MATCHED: confirmed with the counterparty, awaiting settlement;
 * - PENDING: not yet matched, awaiting settlement.
 *
 * Fail age is in business days: the US business days d with
 * expected < d ≤ as-of (so a trade due yesterday and still open is 1 day
 * old). The penalty estimate counts the same days: an open fail to the
 * as-of date, a late settlement to its settle date.
 *
 * Extend here: partial settlements, who fails (us or the counterparty, so
 * paid vs received penalties), daily reference prices for the penalty
 * base, cash-penalty rates for cash fails, buy-in dates.
 */
import { addBusinessDays, businessDaysBetween } from "./calendar";

export type AssetClass = "GOVT_BOND" | "CORP_BOND" | "EQUITY";
export type Status = "PENDING" | "MATCHED" | "SETTLED" | "FAILED";
export const STATUSES: Status[] = ["PENDING", "MATCHED", "SETTLED", "FAILED"];

/** One synthetic trade, as in data/trades.json. */
export interface Trade {
  id: string;
  tradeDate: string;
  side: "BUY" | "SELL";
  identifier: string;
  description: string;
  assetClass: AssetClass;
  quantity: number;
  /** Per 100 face for bonds, per share for equities. */
  price: number;
  counterparty: string;
  matched: boolean;
  /** The day it settled; null while open. */
  settledOn: string | null;
  /** Business days to settlement when not the regular-way default (e.g. 2 for T+2). */
  settlementCycle?: number;
  failReason?: string;
}

/** Regular-way US settlement: T+1 for Treasuries, corporates and equities. */
export const SETTLEMENT_CYCLE: Record<AssetClass, number> = { GOVT_BOND: 1, CORP_BOND: 1, EQUITY: 1 };

export function expectedSettleDate(t: Pick<Trade, "tradeDate" | "assetClass" | "settlementCycle">): string {
  return addBusinessDays(t.tradeDate, t.settlementCycle ?? SETTLEMENT_CYCLE[t.assetClass]);
}

export function statusOf(t: Trade, asOf: string): Status {
  if (t.settledOn !== null && t.settledOn <= asOf) return "SETTLED";
  if (expectedSettleDate(t) < asOf) return "FAILED";
  return t.matched ? "MATCHED" : "PENDING";
}

/** Settlement value in USD: bonds are priced per 100 face. */
export function settlementValue(t: Pick<Trade, "quantity" | "price" | "assetClass">): number {
  return t.assetClass === "EQUITY" ? t.quantity * t.price : (t.quantity * t.price) / 100;
}

/**
 * Business days failed: open fails up to `asOf`, late settlements up to
 * the day they settled; 0 for a trade that settled on time or is not due.
 */
export function failDays(t: Trade, asOf: string): number {
  const expected = expectedSettleDate(t);
  const end = t.settledOn !== null && t.settledOn <= asOf ? t.settledOn : asOf;
  return Math.max(0, businessDaysBetween(expected, end));
}

export type AgingBucket = "1" | "2–5" | "6–10" | ">10";
export const AGING_BUCKETS: AgingBucket[] = ["1", "2–5", "6–10", ">10"];

export function agingBucket(days: number): AgingBucket | null {
  if (days < 1) return null;
  if (days === 1) return "1";
  if (days <= 5) return "2–5";
  if (days <= 10) return "6–10";
  return ">10";
}

/** Daily penalty rates in basis points of the settlement value, by asset class. */
export type PenaltyRates = Record<AssetClass, number>;

/** Penalty estimate: value × rate (bp) / 10,000 × days failed. */
export function penaltyEstimate(t: Trade, asOf: string, rates: PenaltyRates): number {
  return (settlementValue(t) * rates[t.assetClass] * failDays(t, asOf)) / 10_000;
}

/** A trade with everything the page shows. */
export interface TradeRow extends Trade {
  expectedSettle: string;
  status: Status;
  value: number;
  failDays: number;
  bucket: AgingBucket | null;
  penalty: number;
}

export function trackRows(trades: Trade[], asOf: string, rates: PenaltyRates): TradeRow[] {
  return trades.map((t) => {
    const days = failDays(t, asOf);
    const status = statusOf(t, asOf);
    return {
      ...t,
      expectedSettle: expectedSettleDate(t),
      status,
      value: settlementValue(t),
      failDays: days,
      bucket: status === "FAILED" ? agingBucket(days) : null,
      penalty: penaltyEstimate(t, asOf, rates),
    };
  });
}

export interface Tile {
  count: number;
  value: number;
}

export interface Summary {
  dueToday: Tile;
  settledToday: Tile;
  failing: Tile;
  upcoming: Tile;
  /** Penalties accrued on open fails, to the as-of date. */
  openPenalties: number;
  /** Penalties on trades that settled late. */
  latePenalties: number;
}

const tile = (rows: TradeRow[]): Tile => ({ count: rows.length, value: rows.reduce((s, r) => s + r.value, 0) });

export function summarize(rows: TradeRow[], asOf: string): Summary {
  return {
    dueToday: tile(rows.filter((r) => r.expectedSettle === asOf)),
    settledToday: tile(rows.filter((r) => r.status === "SETTLED" && r.settledOn === asOf)),
    failing: tile(rows.filter((r) => r.status === "FAILED")),
    upcoming: tile(rows.filter((r) => r.expectedSettle > asOf && r.status !== "SETTLED")),
    openPenalties: rows.filter((r) => r.status === "FAILED").reduce((s, r) => s + r.penalty, 0),
    latePenalties: rows.filter((r) => r.status === "SETTLED").reduce((s, r) => s + r.penalty, 0),
  };
}

export interface AgingLine {
  bucket: AgingBucket;
  count: number;
  value: number;
  penalty: number;
}

/** Open fails by age bucket, every bucket listed (zeros included). */
export function agingTable(rows: TradeRow[]): AgingLine[] {
  return AGING_BUCKETS.map((bucket) => {
    const hit = rows.filter((r) => r.status === "FAILED" && r.bucket === bucket);
    return {
      bucket,
      count: hit.length,
      value: hit.reduce((s, r) => s + r.value, 0),
      penalty: hit.reduce((s, r) => s + r.penalty, 0),
    };
  });
}

const STATUS_ORDER: Record<Status, number> = { FAILED: 0, PENDING: 1, MATCHED: 2, SETTLED: 3 };

/** Trades due to settle on `asOf`: open ones first (pending, then matched), then settled. */
export function todaysSettlements(rows: TradeRow[], asOf: string): TradeRow[] {
  return rows
    .filter((r) => r.expectedSettle === asOf)
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.value - a.value);
}

export interface TradeFilter {
  status?: Status | "ALL";
  assetClass?: AssetClass | "ALL";
  counterparty?: string;
  /** Case-insensitive match on id, identifier or description. */
  query?: string;
}

/** The trade list's filter; the list is sorted by expected settle date, newest first. */
export function filterTrades(rows: TradeRow[], f: TradeFilter): TradeRow[] {
  const q = f.query?.trim().toLowerCase() ?? "";
  return rows
    .filter(
      (r) =>
        (!f.status || f.status === "ALL" || r.status === f.status) &&
        (!f.assetClass || f.assetClass === "ALL" || r.assetClass === f.assetClass) &&
        (!f.counterparty || f.counterparty === "ALL" || r.counterparty === f.counterparty) &&
        (!q || [r.id, r.identifier, r.description].some((s) => s.toLowerCase().includes(q)))
    )
    .sort((a, b) => b.expectedSettle.localeCompare(a.expectedSettle) || a.id.localeCompare(b.id));
}
