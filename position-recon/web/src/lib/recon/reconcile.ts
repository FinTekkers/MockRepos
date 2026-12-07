/**
 * The reconciliation: two lists of positions in (the trader book and the
 * custodian view, each from its own Position.Search), one row per security
 * out, with a category and the differences. Plain functions, no I/O;
 * decimal strings in and out (decimal.js in between), so no float error
 * creeps into a quantity or a market value.
 *
 * Differences are always custodian − trader.
 *
 * Categories, checked in this order:
 *   MISSING_AT_CUSTODIAN  the trader holds it, the custodian does not
 *   MISSING_AT_TRADER     the custodian holds it, the trader does not
 *   QUANTITY_BREAK        |quantity diff| > tolerance.quantity
 *   PRICE_BREAK           quantities agree but |price diff| > tolerance.price,
 *                         or |MV diff| > tolerance.marketValueBp of the
 *                         trader's MV, or only one side has a market value
 *   MATCHED               everything within tolerance; `hasDiff` is true when
 *                         a difference exists but is inside tolerance
 *
 * Price: positions carry no price field, so the price compared is the
 * implied one, market value ÷ quantity × 100 (per 100 of face).
 *
 * Extend here: a new check (accrued interest, cost basis, settlement
 * status …) is one more comparison in classify() and, if it needs a new
 * category, one more entry in CATEGORIES. Keep a test per rule in
 * web/src/tests/recon-reconcile.test.ts.
 */
import Decimal from "decimal.js";
import { keyOf, type KeySource, type SecurityRef } from "./key";

export const CATEGORIES = [
  "MISSING_AT_CUSTODIAN",
  "MISSING_AT_TRADER",
  "QUANTITY_BREAK",
  "PRICE_BREAK",
  "MATCHED",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Tolerances, as decimal strings (data/recon-config.json). */
export interface Tolerance {
  /** Absolute quantity (face) difference allowed; "0" means exact. */
  quantity: string;
  /** Absolute implied-price difference allowed, per 100 of face. */
  price: string;
  /** Market value difference allowed, in basis points of the trader's MV. */
  marketValueBp: string;
}

/** One position as the server load reads it from a Position.Search. */
export interface PositionRow extends SecurityRef {
  productType: string;
  maturityDate: string | null;
  /** DIRECTED_QUANTITY, exact decimal string. */
  quantity: string;
  /** MARKET_VALUE, exact decimal string; null when the ledger had none. */
  marketValue: string | null;
}

/** One side of a matched security, after keying. */
export interface Side {
  identifier: string;
  keySource: KeySource;
  quantity: string;
  marketValue: string | null;
  price: string | null;
}

export interface ReconRow {
  key: string;
  productType: string;
  maturityDate: string | null;
  trader: Side | null;
  custodian: Side | null;
  quantityDiff: string | null;
  marketValueDiff: string | null;
  priceDiff: string | null;
  category: Category;
  /** MATCHED but with a (within-tolerance) difference. */
  hasDiff: boolean;
  /** Why the row is in its category, in a few words. */
  reason: string;
}

export interface ReconSummary {
  counts: Record<Category, number>;
  /** MATCHED rows that carry a within-tolerance difference. */
  matchedWithDiff: number;
  /** Σ |custodian MV − trader MV| over every row (a missing side counts as 0). */
  totalAbsMarketValueDiff: string;
  traderPositions: number;
  custodianPositions: number;
}

export interface ReconResult {
  rows: ReconRow[];
  summary: ReconSummary;
}

const dec = (s: string | null) => (s === null || s === "" ? null : new Decimal(s));
const str = (d: Decimal | null) => (d === null ? null : d.toString());

/** Implied price per 100 of face, or null without MV or with zero quantity. */
export function impliedPrice(quantity: string, marketValue: string | null): string | null {
  const q = new Decimal(quantity);
  const mv = dec(marketValue);
  if (!mv || q.isZero()) return null;
  return mv.div(q).times(100).toDecimalPlaces(8).toString();
}

interface Keyed {
  key: string;
  row: PositionRow;
  side: Side;
}

/** Key every position; two positions with the same key are summed. */
export function keyPositions(rows: PositionRow[]): Map<string, Keyed> {
  const out = new Map<string, Keyed>();
  for (const row of rows) {
    const { key, source } = keyOf(row);
    const prev = out.get(key);
    const quantity = prev
      ? new Decimal(prev.side.quantity).plus(row.quantity).toString()
      : new Decimal(row.quantity).toString();
    const marketValue = prev
      ? prev.side.marketValue === null || row.marketValue === null
        ? null
        : new Decimal(prev.side.marketValue).plus(row.marketValue).toString()
      : row.marketValue === null
        ? null
        : new Decimal(row.marketValue).toString();
    out.set(key, {
      key,
      row: prev?.row ?? row,
      side: {
        identifier: prev?.side.identifier ?? `${row.identifierType ?? "?"} ${row.identifierValue ?? ""}`.trim(),
        keySource: prev?.side.keySource ?? source,
        quantity,
        marketValue,
        price: impliedPrice(quantity, marketValue),
      },
    });
  }
  return out;
}

/** Category, flags and reason for one security. */
export function classify(
  trader: Side | null,
  custodian: Side | null,
  tolerance: Tolerance
): Pick<ReconRow, "category" | "hasDiff" | "reason" | "quantityDiff" | "marketValueDiff" | "priceDiff"> {
  const tMv = dec(trader?.marketValue ?? null);
  const cMv = dec(custodian?.marketValue ?? null);
  const marketValueDiff =
    tMv || cMv ? str((cMv ?? new Decimal(0)).minus(tMv ?? new Decimal(0))) : null;
  if (!custodian) {
    return {
      category: "MISSING_AT_CUSTODIAN",
      hasDiff: true,
      reason: "Held in the trader book only",
      quantityDiff: str(new Decimal(trader!.quantity).neg()),
      marketValueDiff,
      priceDiff: null,
    };
  }
  if (!trader) {
    return {
      category: "MISSING_AT_TRADER",
      hasDiff: true,
      reason: "Held at the custodian only",
      quantityDiff: custodian.quantity,
      marketValueDiff,
      priceDiff: null,
    };
  }
  const qDiff = new Decimal(custodian.quantity).minus(trader.quantity);
  const pDiff =
    trader.price !== null && custodian.price !== null
      ? new Decimal(custodian.price).minus(trader.price)
      : null;
  const base = {
    quantityDiff: qDiff.toString(),
    marketValueDiff,
    priceDiff: str(pDiff),
  };
  if (qDiff.abs().gt(tolerance.quantity)) {
    return { ...base, category: "QUANTITY_BREAK", hasDiff: true, reason: "Quantity differs" };
  }
  if ((tMv === null) !== (cMv === null)) {
    return {
      ...base,
      category: "PRICE_BREAK",
      hasDiff: true,
      reason: `Market value on the ${tMv ? "trader" : "custodian"} side only`,
    };
  }
  if (tMv && cMv) {
    const mvDiff = cMv.minus(tMv).abs();
    const mvLimit = tMv.abs().times(tolerance.marketValueBp).div(10_000);
    if (pDiff && pDiff.abs().gt(tolerance.price)) {
      return { ...base, category: "PRICE_BREAK", hasDiff: true, reason: "Price beyond tolerance" };
    }
    if (mvDiff.gt(mvLimit)) {
      return {
        ...base,
        category: "PRICE_BREAK",
        hasDiff: true,
        reason: "Market value beyond tolerance",
      };
    }
  }
  const hasDiff = !qDiff.isZero() || (marketValueDiff !== null && !new Decimal(marketValueDiff).isZero());
  return {
    ...base,
    category: "MATCHED",
    hasDiff,
    reason: hasDiff ? "Within tolerance" : "Exact match",
  };
}

/** Reconcile the trader book against the custodian view. */
export function reconcile(
  traderRows: PositionRow[],
  custodianRows: PositionRow[],
  tolerance: Tolerance
): ReconResult {
  const trader = keyPositions(traderRows);
  const custodian = keyPositions(custodianRows);
  const keys = [...new Set([...trader.keys(), ...custodian.keys()])];
  const rows: ReconRow[] = keys.map((key) => {
    const t = trader.get(key) ?? null;
    const c = custodian.get(key) ?? null;
    const row = (t ?? c)!.row;
    return {
      key,
      productType: row.productType,
      maturityDate: row.maturityDate,
      trader: t?.side ?? null,
      custodian: c?.side ?? null,
      ...classify(t?.side ?? null, c?.side ?? null, tolerance),
    };
  });
  return { rows, summary: summarise(rows, trader.size, custodian.size) };
}

export function summarise(
  rows: ReconRow[],
  traderPositions: number,
  custodianPositions: number
): ReconSummary {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  let total = new Decimal(0);
  let matchedWithDiff = 0;
  for (const r of rows) {
    counts[r.category]++;
    if (r.category === "MATCHED" && r.hasDiff) matchedWithDiff++;
    if (r.marketValueDiff !== null) total = total.plus(new Decimal(r.marketValueDiff).abs());
  }
  return {
    counts,
    matchedWithDiff,
    totalAbsMarketValueDiff: total.toString(),
    traderPositions,
    custodianPositions,
  };
}
