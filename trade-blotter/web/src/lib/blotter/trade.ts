/**
 * The blotter's core logic, as plain functions with no gRPC or SvelteKit:
 * product kinds and settlement conventions, the default settle date, trade
 * validation, notional, and the position table. The server load and action
 * (src/lib/server/blotter-page.ts) call these; tests call them directly.
 *
 * Extend here: more product kinds (bills' T+0, corporates' T+1, options),
 * a fat-finger notional limit, sell-versus-position pre-checks, accrued
 * interest on bond notionals, per-currency FX calendars.
 */
import { addBusinessDays, isBusinessDay, isIsoDate } from "./calendar";

/** A security the blotter can trade: recorded, with its last recorded price. */
export interface UniverseSecurity {
  securityId: string;
  identifier: string;
  /** ProductTypeProto name, e.g. "TREASURY_NOTE", "ETF", "FX_SPOT". */
  productType: string;
  label: string;
  /** The last recorded price as an exact decimal string, and its date; null if none. */
  lastPrice: string | null;
  lastPriceDate: string | null;
}

export type Kind = "TREASURY" | "EQUITY" | "FX";

const KINDS: Record<string, Kind> = {
  TBILL: "TREASURY",
  TREASURY_NOTE: "TREASURY",
  TREASURY_BOND: "TREASURY",
  TIPS: "TREASURY",
  FRN: "TREASURY",
  ETF: "EQUITY",
  EQUITY: "EQUITY",
  COMMON_STOCK: "EQUITY",
  FX_SPOT: "FX",
};

export function kindOf(productType: string): Kind | null {
  return KINDS[productType] ?? null;
}

/**
 * Business days from trade to settlement: US Treasuries T+1 (regular way),
 * US equities and ETFs T+1 (since May 2024), FX spot T+2.
 */
export const SETTLEMENT_LAG: Record<Kind, number> = { TREASURY: 1, EQUITY: 1, FX: 2 };

/** The regular-way settle date, or null for a product with no convention here. */
export function defaultSettleDate(tradeDate: string, productType: string): string | null {
  const kind = kindOf(productType);
  if (!kind || !isIsoDate(tradeDate)) return null;
  return addBusinessDays(tradeDate, SETTLEMENT_LAG[kind]);
}

/** Treasury prices are quoted per 100 face; equity and FX prices per unit. */
export function priceDivisor(productType: string): number {
  return kindOf(productType) === "TREASURY" ? 100 : 1;
}

/** USD value of `quantity` at `price` (FX: base-currency amount × USD per unit). */
export function notional(quantity: number, price: number, productType: string): number {
  return (quantity * price) / priceDivisor(productType);
}

/** How far a price may stray from the last recorded price: ±10%. */
export const PRICE_TOLERANCE = 0.1;

export type Side = "BUY" | "SELL";

export interface TradeForm {
  identifier: string;
  side: string;
  quantity: string;
  price: string;
  tradeDate: string;
  settleDate: string;
}

export interface ValidTrade {
  security: UniverseSecurity;
  side: Side;
  /** Exact decimal strings (commas removed), as sent to the ledger. */
  quantity: string;
  price: string;
  tradeDate: string;
  settleDate: string;
  /** True when the settle date was left blank and filled with the default. */
  settleDefaulted: boolean;
}

export type FieldErrors = Partial<Record<keyof TradeForm, string>>;

export type Validation = { ok: true; trade: ValidTrade } | { ok: false; errors: FieldErrors };

/** "1,000,000" → "1000000"; null when it is not a plain decimal number. */
export function parseAmount(raw: string): string | null {
  const s = raw.replace(/[,\s_]/g, "");
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(s) ? s : null;
}

/** |price / last − 1|, e.g. 0.02 for 2%. */
export function priceDeviation(price: number, last: number): number {
  return Math.abs(price / last - 1);
}

/**
 * Checks one trade entry. `security` is what the lookup found for the
 * typed identifier (undefined: nothing found). Every failing field gets its
 * own message, so the form can show them all at once.
 */
export function validateTrade(form: TradeForm, security: UniverseSecurity | undefined): Validation {
  const errors: FieldErrors = {};
  const identifier = form.identifier.trim();

  if (!identifier) errors.identifier = "Security is required.";
  else if (!security) errors.identifier = `No security found for "${identifier}".`;

  if (!form.side) errors.side = "Side is required.";
  else if (form.side !== "BUY" && form.side !== "SELL") errors.side = "Side must be BUY or SELL.";

  const quantity = form.quantity.trim() ? parseAmount(form.quantity) : null;
  if (!form.quantity.trim()) errors.quantity = "Quantity is required.";
  else if (quantity === null) errors.quantity = "Quantity must be a number.";
  else if (!(Number(quantity) > 0)) errors.quantity = "Quantity must be positive.";

  const price = form.price.trim() ? parseAmount(form.price) : null;
  if (!form.price.trim()) errors.price = "Price is required.";
  else if (price === null) errors.price = "Price must be a number.";
  else if (!(Number(price) > 0)) errors.price = "Price must be positive.";
  else if (security) {
    if (security.lastPrice === null) {
      errors.price = `No recorded price for ${security.identifier} to check against.`;
    } else {
      const last = Number(security.lastPrice);
      const dev = priceDeviation(Number(price), last);
      if (dev > PRICE_TOLERANCE + 1e-12) {
        const lo = last * (1 - PRICE_TOLERANCE);
        const hi = last * (1 + PRICE_TOLERANCE);
        errors.price =
          `Price ${price} is ${(dev * 100).toFixed(1)}% from the last price ${security.lastPrice} ` +
          `(${security.lastPriceDate}); allowed ${trim(lo)} to ${trim(hi)}.`;
      }
    }
  }

  const tradeDate = form.tradeDate.trim();
  if (!tradeDate) errors.tradeDate = "Trade date is required.";
  else if (!isIsoDate(tradeDate)) errors.tradeDate = "Trade date must be a date (YYYY-MM-DD).";

  let settleDate = form.settleDate.trim();
  let settleDefaulted = false;
  if (!settleDate && security && isIsoDate(tradeDate)) {
    const d = defaultSettleDate(tradeDate, security.productType);
    if (d) {
      settleDate = d;
      settleDefaulted = true;
    }
  }
  if (!settleDate) {
    if (security && isIsoDate(tradeDate)) errors.settleDate = "Settle date is required for this product.";
  } else if (!isIsoDate(settleDate)) errors.settleDate = "Settle date must be a date (YYYY-MM-DD).";
  else if (isIsoDate(tradeDate) && settleDate < tradeDate) {
    errors.settleDate = `Settle date ${settleDate} is before the trade date ${tradeDate}.`;
  } else if (!isBusinessDay(settleDate)) errors.settleDate = `Settle date ${settleDate} is not a US business day.`;

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    trade: {
      security: security!,
      side: form.side as Side,
      quantity: quantity!,
      price: price!,
      tradeDate,
      settleDate,
      settleDefaulted,
    },
  };
}

/** A price bound shown to 6 significant decimals, trailing zeros dropped. */
function trim(x: number): string {
  return String(Number(x.toFixed(6)));
}

// ------------------------------------------------------------ positions

/** One Position.Search row as the page reads it. */
export interface PositionInput {
  securityId: string;
  /** DIRECTED_QUANTITY, exact decimal string. */
  quantity: string;
}

export interface PositionRow {
  securityId: string;
  identifier: string;
  label: string;
  productType: string;
  quantity: number;
  lastPrice: number | null;
  lastPriceDate: string | null;
  /** USD at the last recorded price; null without one. */
  marketValue: number | null;
}

/**
 * The position table: each position joined to its security and last
 * price, in universe order (positions in securities outside the universe
 * last, by id), with the market value at the last recorded price.
 */
export function positionRows(positions: PositionInput[], universe: UniverseSecurity[]): PositionRow[] {
  const order = new Map(universe.map((s, i) => [s.securityId, i]));
  return positions
    .map((p) => {
      const s = universe.find((u) => u.securityId === p.securityId);
      const quantity = Number(p.quantity);
      const last = s?.lastPrice != null ? Number(s.lastPrice) : null;
      return {
        securityId: p.securityId,
        identifier: s?.identifier ?? p.securityId,
        label: s?.label ?? "",
        productType: s?.productType ?? "",
        quantity,
        lastPrice: last,
        lastPriceDate: s?.lastPriceDate ?? null,
        marketValue: s && last !== null ? notional(quantity, last, s.productType) : null,
      };
    })
    .sort(
      (a, b) =>
        (order.get(a.securityId) ?? Infinity) - (order.get(b.securityId) ?? Infinity) ||
        a.securityId.localeCompare(b.securityId)
    );
}

/** The table's total market value (rows without a price are left out). */
export function totalMarketValue(rows: PositionRow[]): number {
  return rows.reduce((s, r) => s + (r.marketValue ?? 0), 0);
}
