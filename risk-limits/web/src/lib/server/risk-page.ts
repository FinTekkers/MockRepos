/**
 * The page's server side, without SvelteKit: the load (book, limits,
 * monitor, alert log) and the "try a trade" action (safeguard). The route's
 * +page.server.ts only wires these up, so tests call them directly.
 *
 * The book is recorded data, so it is loaded once per as-of date and kept
 * (a failed load is not kept, so the next request tries again). The limits
 * file is read on every request, so an edit shows on reload.
 */
import { valuedRows, parseTrade, type Book, type BookRow, type Side } from "../risk/book";
import { monitor, type LimitStatus } from "../risk/limits";
import { checkTrade } from "../risk/safeguard";
import { alertLog, type Alert, type AlertLog } from "./alerts";
import { loadBook } from "./book";
import { bookAsOf, readLimits } from "./data";

export interface BookSummary {
  positions: number;
  valued: number;
  marketValue: number;
  dv01: number;
  /** Market-value weighted modified duration. */
  modifiedDuration: number;
}

export type RiskPageData =
  | {
      ok: true;
      book: Book;
      summary: BookSummary;
      limits: LimitStatus[];
      warnAt: number;
      alerts: Alert[];
    }
  | { ok: false; asOf: string; error: string; alerts: Alert[] };

export interface TradeResult {
  values: { securityId: string; side: string; quantity: string };
  error?: string;
  decision?: {
    accepted: boolean;
    reasons: string[];
    cusip: string;
    side: Side;
    quantity: number;
    /** Each limit after the trade (whether or not it is accepted). */
    after: LimitStatus[];
  };
}

const books = new Map<string, Promise<Book>>();

export function getBook(asOf: string): Promise<Book> {
  let book = books.get(asOf);
  if (!book) {
    book = loadBook(asOf);
    books.set(asOf, book);
    book.catch(() => books.delete(asOf));
  }
  return book;
}

/** Tests: forget the loaded books. */
export function resetBooks(): void {
  books.clear();
}

export function summarize(rows: BookRow[]): BookSummary {
  const valued = valuedRows(rows);
  const marketValue = valued.reduce((s, r) => s + r.marketValue!, 0);
  return {
    positions: rows.length,
    valued: valued.length,
    marketValue,
    dv01: valued.reduce((s, r) => s + r.dv01!, 0),
    modifiedDuration:
      marketValue === 0 ? 0 : valued.reduce((s, r) => s + r.marketValue! * r.modifiedDuration!, 0) / marketValue,
  };
}

const message = (e: unknown) => (e as { details?: string })?.details || (e as Error)?.message || String(e);

export async function loadRiskPage(log: AlertLog = alertLog): Promise<RiskPageData> {
  const asOf = bookAsOf();
  let book: Book;
  try {
    book = await getBook(asOf);
  } catch (e) {
    console.log(`Could not load the book for ${asOf}:`, message(e));
    return { ok: false, asOf, error: `The book for ${asOf} is unavailable: ${message(e)}`, alerts: log.list() };
  }
  const config = readLimits();
  const limits = monitor(book.rows, config);
  log.noteBreaches(limits);
  return { ok: true, book, summary: summarize(book.rows), limits, warnAt: config.warnAt, alerts: log.list() };
}

/** The "try a trade" form: check it; log a rejection with its reasons. */
export async function tryTrade(form: FormData, log: AlertLog = alertLog): Promise<TradeResult> {
  const values = {
    securityId: String(form.get("securityId") ?? ""),
    side: String(form.get("side") ?? ""),
    quantity: String(form.get("quantity") ?? ""),
  };
  const book = await getBook(bookAsOf());
  const parsed = parseTrade(book.rows, values);
  if (!parsed.ok) return { values, error: parsed.error };
  const { trade } = parsed;
  const decision = checkTrade(book.rows, readLimits(), trade);
  const cusip = book.rows.find((r) => r.securityId === trade.securityId)!.cusip;
  if (!decision.accepted) {
    for (const reason of decision.reasons) {
      log.append({ kind: "TRADE_REJECTED", reason, trade: { ...trade, cusip } });
    }
  }
  return {
    values,
    decision: {
      accepted: decision.accepted,
      reasons: decision.reasons,
      cusip,
      side: trade.side,
      quantity: trade.quantity,
      after: decision.after,
    },
  };
}
