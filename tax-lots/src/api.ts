// The REST API, on plain node:http (no framework). createApi returns a
// request listener, so the tests and src/server.ts serve the same thing.
//
//   GET  /transactions                         the (synthetic) trades in data/transactions.json
//   GET  /lots?method=&asOf=&price=T:P         open lots, cost, unrealized gain at a price
//   GET  /realized?year=&method=               realized gains, short vs long term, wash-sale flags
//   POST /simulate-sale                        what-if sale (nothing is saved), compared across methods
//   GET  /openapi.json                         OpenAPI 3.1 description
//
// Errors are JSON { "error": "..." } with 400 (bad input), 404 (no route),
// 405 (wrong method) or 413 (body over 64 KB).
// Extend here: auth, accounts, persistence (POST /transactions), CSV export (Form 8949).
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { parseDate } from "./dates.js";
import { TaxLotError } from "./errors.js";
import {
  METHODS,
  parseMethod,
  replay,
  simulateSale,
  totals,
  valueLots,
  type GainTotals,
  type Lot,
  type Method,
  type Realized,
} from "./lots.js";
import { Dec, money, parseDecimal, perShare, qty, sum, ZERO } from "./money.js";
import { openapi } from "./openapi.js";
import { parseLotPicks, parseTicker, type Book } from "./transactions.js";

const MAX_BODY = 64 * 1024;

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body, null, 2));
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: Record<string, string> = {}
  ) {
    super(message);
  }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "request body over 64 KB");
    chunks.push(chunk as Buffer);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TaxLotError(400, "request body must be a JSON object");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new TaxLotError(400, "request body must be a JSON object");
  return body as Record<string, unknown>;
}

const gainJson = (g: GainTotals) => ({ proceeds: money(g.proceeds), basis: money(g.basis), gain: money(g.gain) });

function totalsJson(rows: Realized[]) {
  const t = totals(rows);
  return { shortTerm: gainJson(t.shortTerm), longTerm: gainJson(t.longTerm), total: gainJson(t.total), washSaleFlags: t.washSaleFlags };
}

const realizedJson = (r: Realized) => ({
  saleId: r.saleId,
  ticker: r.ticker,
  saleDate: r.saleDate,
  lotId: r.lotId,
  openDate: r.openDate,
  quantity: qty(r.quantity),
  proceeds: money(r.proceeds),
  basis: money(r.basis),
  gain: money(r.gain),
  term: r.term,
  selection: r.selection,
  washSale: r.washSale,
  ...(r.washSale ? { washSaleBuys: r.washSaleBuys } : {}),
});

const lotJson = (l: Lot) => ({
  lotId: l.id,
  ticker: l.ticker,
  openDate: l.openDate,
  quantity: qty(l.quantity),
  costPerShare: perShare(l.cost.div(l.quantity)),
  cost: money(l.cost),
});

/** price=AAPL:240 (repeatable, or comma-separated) over the book's marks. */
export function parsePrices(values: string[], marks: Record<string, Dec>): { prices: Record<string, Dec>; overridden: string[] } {
  const prices = { ...marks };
  const overridden: string[] = [];
  for (const item of values.flatMap((v) => v.split(",")).filter(Boolean)) {
    const [t, p, extra] = item.split(":");
    if (p === undefined || extra !== undefined) throw new TaxLotError(400, `price must be TICKER:PRICE, e.g. AAPL:240 (got ${item})`);
    const ticker = parseTicker(t, "price ticker");
    prices[ticker] = parseDecimal(p, `price for ${ticker}`, { positive: true });
    overridden.push(ticker);
  }
  return { prices, overridden };
}

function parseYear(v: string | undefined): number | undefined {
  if (v === undefined || v === "") return undefined;
  if (!/^\d{4}$/.test(v)) throw new TaxLotError(400, "year must be a four-digit year, e.g. 2025");
  return Number(v);
}

export function createApi(book: Book): RequestListener {
  const txns = book.transactions;
  // Fail at start-up, not on the first request, if the book does not replay.
  for (const m of METHODS) replay(txns, m);

  function lotsResponse(method: Method, asOf: string, priceArgs: string[]) {
    const { lots } = replay(txns, method, { until: asOf });
    const { prices, overridden } = parsePrices(priceArgs, book.marks.prices);
    const valued = valueLots(lots, prices, asOf);
    const tickers = [...new Set(valued.map((l) => l.ticker))].sort();
    return {
      method,
      asOf,
      prices: Object.fromEntries(tickers.map((t) => [t, { price: money(prices[t]), source: overridden.includes(t) ? "query" : `marks ${book.marks.date} (synthetic)` }])),
      lots: valued.map((l) => ({ ...lotJson(l), price: money(l.price), marketValue: money(l.marketValue), unrealized: money(l.unrealized), term: l.term })),
      byTicker: tickers.map((t) => {
        const ls = valued.filter((l) => l.ticker === t);
        const quantity = sum(ls.map((l) => l.quantity));
        const cost = sum(ls.map((l) => l.cost));
        const mv = sum(ls.map((l) => l.marketValue));
        return { ticker: t, quantity: qty(quantity), cost: money(cost), averageCost: perShare(cost.div(quantity)), marketValue: money(mv), unrealized: money(mv.minus(cost)) };
      }),
      totals: {
        cost: money(sum(valued.map((l) => l.cost))),
        marketValue: money(sum(valued.map((l) => l.marketValue))),
        unrealized: money(sum(valued.map((l) => l.unrealized))),
        unrealizedShortTerm: money(sum(valued.filter((l) => l.term === "short").map((l) => l.unrealized))),
        unrealizedLongTerm: money(sum(valued.filter((l) => l.term === "long").map((l) => l.unrealized))),
      },
    };
  }

  function realizedResponse(method: Method, year: number | undefined) {
    const rows = replay(txns, method).realized.filter((r) => year === undefined || r.saleDate.startsWith(`${year}-`));
    return { method, year: year ?? null, rows: rows.map(realizedJson), totals: totalsJson(rows) };
  }

  function simulateResponse(body: Record<string, unknown>) {
    const sale = {
      ticker: parseTicker(body.ticker),
      quantity: parseDecimal(body.quantity, "quantity", { positive: true }),
      price: parseDecimal(body.price, "price", { positive: true }),
      date: parseDate(body.date, "date"),
      fees: body.fees === undefined ? ZERO : parseDecimal(body.fees, "fees", { min0: true }),
      lots: parseLotPicks(body.lots),
    };
    const method = parseMethod(body.method, sale.lots ? "SPECIFIC" : "FIFO");
    const rows = simulateSale(txns, method, sale);
    const compare = METHODS.filter((m) => m !== "SPECIFIC" || sale.lots).map((m) => {
      const t = totals(simulateSale(txns, m, sale));
      return { method: m, shortTerm: money(t.shortTerm.gain), longTerm: money(t.longTerm.gain), total: money(t.total.gain), washSaleFlags: t.washSaleFlags };
    });
    return {
      sale: { ticker: sale.ticker, quantity: qty(sale.quantity), price: money(sale.price), date: sale.date, fees: money(sale.fees) },
      method,
      rows: rows.map(realizedJson),
      totals: totalsJson(rows),
      compare,
      note: "What-if only: nothing is saved. Uses transactions on or before the sale date; wash sales also look at later buys.",
    };
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const q = (k: string) => url.searchParams.get(k) ?? undefined;
      const method = req.method ?? "GET";
      const only = (allowed: string) => {
        if (method !== allowed) throw new HttpError(405, `use ${allowed}`, { allow: allowed });
      };
      switch (url.pathname) {
        case "/openapi.json":
          only("GET");
          return send(res, 200, openapi);
        case "/transactions":
          only("GET");
          return send(res, 200, {
            account: book.account,
            synthetic: true,
            transactions: txns.map((t) => ({
              id: t.id, date: t.date, ticker: t.ticker, side: t.side, quantity: qty(t.quantity), price: money(t.price), fees: money(t.fees),
              ...(t.lots ? { lots: t.lots.map((p) => ({ lot: p.lot, quantity: qty(p.quantity) })) } : {}),
            })),
          });
        case "/lots":
          only("GET");
          return send(res, 200, lotsResponse(parseMethod(q("method")), q("asOf") ? parseDate(q("asOf"), "asOf") : book.marks.date, url.searchParams.getAll("price")));
        case "/realized":
          only("GET");
          return send(res, 200, realizedResponse(parseMethod(q("method")), parseYear(q("year"))));
        case "/simulate-sale":
          only("POST");
          return send(res, 200, simulateResponse(await readJson(req)));
        default:
          throw new TaxLotError(404, `no route ${url.pathname}`);
      }
    } catch (e) {
      if (e instanceof TaxLotError) return send(res, e.status, { error: e.message });
      if (e instanceof HttpError) return send(res, e.status, { error: e.message }, e.headers);
      console.error(e);
      return send(res, 500, { error: "internal error" });
    }
  };
}
