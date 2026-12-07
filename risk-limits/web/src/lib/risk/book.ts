/**
 * The book the monitor works on: one row per position, with the risk the
 * valuation service returned for it. Plain data (no protos), so it goes
 * from the server load to the page as is, and the pure functions here, in
 * limits.ts and in safeguard.ts can be tested without any gRPC.
 *
 * Numbers are JavaScript numbers, parsed from the services' exact decimal
 * strings (kept in `raw` for display and audit). That is plenty for limit
 * utilisation; a production version that books trades would keep decimals.
 */

export interface BookRow {
  /** The security's UUID, as the ledger keys it. */
  securityId: string;
  cusip: string;
  /** ProductTypeProto name, e.g. TREASURY_NOTE. */
  productType: string;
  issuer: string;
  /** ISO date. */
  maturity: string;
  /** Face amount held (DIRECTED_QUANTITY); negative is short. */
  quantity: number;
  /** The clean price the position was valued at (Price.Search). */
  price: number | null;
  /** Valuation.RunValuation for the position's quantity. Null when the
   * position could not be valued (see `unvalued`). */
  marketValue: number | null;
  modifiedDuration: number | null;
  dv01: number | null;
  /** Why the row has no risk, when it has none. */
  unvalued?: string;
  /** The services' exact decimal strings. */
  raw: { quantity: string; price?: string; marketValue?: string; modifiedDuration?: string; dv01?: string };
}

export interface Book {
  /** ISO date the book is as of (trades on or before it, priced on it). */
  asOf: string;
  portfolio: string;
  /** How the rows were chosen from the portfolio (see server/book.ts). */
  selection: string;
  rows: BookRow[];
}

export type Side = "BUY" | "SELL";

/** A proposed trade, in face amount. */
export interface Trade {
  securityId: string;
  side: Side;
  quantity: number;
}

/** Rows that carry risk (valued); the monitor only counts these. */
export function valuedRows(rows: BookRow[]): BookRow[] {
  return rows.filter((r) => r.dv01 !== null && r.marketValue !== null);
}

/**
 * The book as if `trade` were done.
 *
 * STARTER SIMPLIFICATION: DV01 and market value are scaled linearly by
 * quantity from the position's recorded valuation (per-unit DV01 × new
 * face), and modified duration is unchanged. That is exact for DV01 and
 * market value at an unchanged price, but it is not a new valuation call.
 * Extend here: re-value the new quantity through Valuation.RunValuation,
 * and allow securities the book does not hold yet.
 */
export function applyTrade(rows: BookRow[], trade: Trade): BookRow[] {
  const signed = trade.side === "BUY" ? trade.quantity : -trade.quantity;
  return rows.map((row) => {
    if (row.securityId !== trade.securityId) return row;
    const quantity = row.quantity + signed;
    const k = row.quantity === 0 ? 0 : quantity / row.quantity;
    return {
      ...row,
      quantity,
      marketValue: row.marketValue === null ? null : row.marketValue * k,
      dv01: row.dv01 === null ? null : row.dv01 * k,
    };
  });
}

/** A trade from untrusted form input, or the reason it is not one. */
export function parseTrade(
  rows: BookRow[],
  input: { securityId?: unknown; side?: unknown; quantity?: unknown }
): { ok: true; trade: Trade } | { ok: false; error: string } {
  const securityId = String(input.securityId ?? "");
  const row = rows.find((r) => r.securityId === securityId);
  if (!row) return { ok: false, error: "Pick a security from the book." };
  if (row.dv01 === null) return { ok: false, error: `${row.cusip} has no valuation, so its risk is unknown.` };
  const side = String(input.side ?? "").toUpperCase();
  if (side !== "BUY" && side !== "SELL") return { ok: false, error: "Side must be BUY or SELL." };
  const text = String(input.quantity ?? "").replace(/[,_\s]/g, "");
  const quantity = Number(text);
  if (!text || !Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, error: "Quantity must be a positive face amount." };
  }
  return { ok: true, trade: { securityId, side, quantity } };
}
