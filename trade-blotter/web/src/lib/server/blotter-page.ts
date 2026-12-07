/**
 * The page's server side, without SvelteKit: the load (universe with last
 * prices, portfolio, blotter, positions) and the "book" action. The
 * route's +page.server.ts only wires these up, so tests call them directly
 * against a mock on a loopback port.
 *
 * Every read and the booking go through the mock gRPC server
 * (src/lib/server/grpc.ts): Security.Search and Price.Search for the
 * universe, Portfolio.Search for the portfolio, Transaction.Search for the
 * blotter, Position.Search for the positions and
 * Transaction.CreateOrUpdate to book. The page keeps no state of its own:
 * the mock ledger is the book.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FieldProto,
  IdentifierTypeProto,
  MeasureProto,
  Position,
  ProductTypeProto,
  UUID,
  decimalString,
  enumName,
  isoOfLocalDate,
  timestampMillis,
  type PortfolioProto,
  type SecurityProto,
  type TransactionProto,
} from "../../../../shared/ledger";
import { notional, positionRows, totalMarketValue, validateTrade } from "../blotter/trade";
import type { FieldErrors, PositionRow, TradeForm, UniverseSecurity } from "../blotter/trade";
import {
  createTransaction,
  searchPortfolios,
  searchPositions,
  searchPrices,
  searchSecurities,
  searchTransactions,
} from "./grpc";
import {
  createTransactionRequest,
  latestPriceRequest,
  portfolioSearchRequest,
  positionRequest,
  securitySearchRequest,
  transactionSearchRequest,
  type IdentifierType,
} from "./requests";

const DATA_DIR = process.env.MOCK_DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../../../../data");

interface UniverseFile {
  portfolioNameFilter: string;
  securities: { identifier: string; type: keyof typeof IdentifierTypeProto }[];
}

export function readUniverseFile(): UniverseFile {
  return JSON.parse(readFileSync(join(DATA_DIR, "universe.json"), "utf8"));
}

/** Today's date in New York, the trade date's default. */
export function todayInNewYork(nowMs: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(nowMs));
}

const idOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString() ?? "";

/** "UST 4.625% 2028-10-31" for a Treasury; the description otherwise. */
export function securityLabel(s: SecurityProto): string {
  const bond = s.getBondDetails();
  if (bond && bond.getMaturityDate()) {
    const coupon = Number(decimalString(bond.getCouponRate()) || 0);
    return `UST ${coupon}% ${isoOfLocalDate(bond.getMaturityDate())}`;
  }
  return s.getDescription() || enumName(ProductTypeProto, s.getProductType());
}

/** CUSIP for a 9-character CUSIP-shaped id, else an exchange ticker ("SPY", "EUR/USD"). */
export function identifierTypeFor(value: string): IdentifierType {
  return /^[0-9]{3}[0-9A-Z]{5}[0-9]$/.test(value.trim().toUpperCase())
    ? IdentifierTypeProto.CUSIP
    : IdentifierTypeProto.EXCH_TICKER;
}

export interface FoundSecurity {
  proto: SecurityProto;
  view: UniverseSecurity;
}

/** The lookup: Security.Search by identifier, then the last price (Price.Search). */
export async function lookupSecurity(
  identifier: string,
  nowMs: number,
  type: IdentifierType = identifierTypeFor(identifier)
): Promise<FoundSecurity | undefined> {
  const value = identifier.trim().toUpperCase();
  const found = (await searchSecurities(securitySearchRequest(value, type, nowMs))).flatMap((r) =>
    r.getSecurityResponseList()
  );
  const proto = found[0];
  if (!proto) return undefined;
  const securityId = idOf(proto.getUuid());
  const price = (await searchPrices(latestPriceRequest(securityId, nowMs))).flatMap((r) => r.getPriceResponseList())[0];
  return {
    proto,
    view: {
      securityId,
      identifier: proto.getIdentifiersList()[0]?.getIdentifierValue() ?? value,
      productType: enumName(ProductTypeProto, proto.getProductType()),
      label: securityLabel(proto),
      lastPrice: price ? decimalString(price.getPrice()) || null : null,
      lastPriceDate: price ? new Date(timestampMillis(price.getAsOf())).toISOString().slice(0, 10) : null,
    },
  };
}

/** Each universe entry, looked up as the trade form does. */
export async function loadUniverse(nowMs: number): Promise<UniverseSecurity[]> {
  const out: UniverseSecurity[] = [];
  for (const e of readUniverseFile().securities) {
    const hit = await lookupSecurity(e.identifier, nowMs, IdentifierTypeProto[e.type]);
    if (!hit) throw new Error(`universe security ${e.identifier} not found`);
    out.push(hit.view);
  }
  return out;
}

export interface PortfolioView {
  id: string;
  name: string;
}

export async function loadPortfolios(nowMs: number): Promise<{ views: PortfolioView[]; protos: PortfolioProto[] }> {
  const protos = (await searchPortfolios(portfolioSearchRequest(readUniverseFile().portfolioNameFilter, nowMs))).flatMap(
    (r) => r.getPortfolioResponseList()
  );
  return { protos, views: protos.map((p) => ({ id: idOf(p.getUuid()), name: p.getPortfolioName() })) };
}

export interface BlotterRow {
  id: string;
  bookedAt: string;
  side: string;
  identifier: string;
  label: string;
  quantity: string;
  price: string;
  notional: number;
  tradeDate: string;
  settleDate: string;
}

/** Transaction.Search's answer as blotter rows, newest booking first. */
export function blotterRows(transactions: TransactionProto[]): BlotterRow[] {
  return transactions
    .map((t, i) => {
      const s = t.getSecurity()!;
      const quantity = decimalString(t.getQuantity()) ?? "";
      const price = decimalString(t.getPrice()?.getPrice()) ?? "";
      const productType = enumName(ProductTypeProto, s.getProductType());
      return {
        i,
        row: {
          id: idOf(t.getUuid()),
          bookedAt: new Date(timestampMillis(t.getAsOf())).toISOString(),
          side: t.getTransactionType() === 1 ? "BUY" : t.getTransactionType() === 2 ? "SELL" : String(t.getTransactionType()),
          identifier: s.getIdentifiersList()[0]?.getIdentifierValue() ?? "",
          label: securityLabel(s),
          quantity,
          price,
          notional: notional(Number(quantity), Number(price), productType),
          tradeDate: isoOfLocalDate(t.getTradeDate()),
          settleDate: isoOfLocalDate(t.getSettlementDate()),
        },
      };
    })
    .sort((a, b) => b.i - a.i)
    .map((x) => x.row);
}

export type BlotterPageData =
  | {
      ok: true;
      today: string;
      portfolio: PortfolioView;
      portfolios: PortfolioView[];
      universe: UniverseSecurity[];
      blotter: BlotterRow[];
      positions: PositionRow[];
      totalMarketValue: number;
    }
  | { ok: false; error: string };

const message = (e: unknown) => (e as { details?: string })?.details || (e as Error)?.message || String(e);

export async function loadBlotterPage(nowMs = Date.now()): Promise<BlotterPageData> {
  try {
    const universe = await loadUniverse(nowMs);
    const { views } = await loadPortfolios(nowMs);
    const portfolio = views[0];
    if (!portfolio) return { ok: false, error: "No portfolio found." };
    const transactions = (await searchTransactions(transactionSearchRequest(portfolio.name, nowMs))).flatMap((r) =>
      r.getTransactionResponseList()
    );
    const positions = (await searchPositions(positionRequest(portfolio.name, nowMs)))
      .flatMap((r) => r.getPositionsList())
      .map((p) => ({
        securityId: String(new Position(p).getFieldValue(FieldProto.SECURITY_ID)),
        quantity:
          decimalString(
            p.getMeasuresList().find((m) => m.getMeasure() === MeasureProto.DIRECTED_QUANTITY)?.getMeasureDecimalValue()
          ) ?? "0",
      }));
    const rows = positionRows(positions, universe);
    return {
      ok: true,
      today: todayInNewYork(nowMs),
      portfolio,
      portfolios: views,
      universe,
      blotter: blotterRows(transactions),
      positions: rows,
      totalMarketValue: totalMarketValue(rows),
    };
  } catch (e) {
    return { ok: false, error: `The blotter is unavailable: ${message(e)}` };
  }
}

export interface BookResult {
  values: TradeForm & { portfolioId: string };
  /** Field-level validation messages (nothing was sent to the ledger). */
  errors?: FieldErrors;
  /** The ledger's refusal: its gRPC status name and details. */
  rejected?: { code: string; details: string };
  booked?: BlotterRow & { settleDefaulted: boolean };
}

const STATUS: Record<number, string> = { 3: "INVALID_ARGUMENT", 5: "NOT_FOUND", 9: "FAILED_PRECONDITION", 12: "UNIMPLEMENTED" };

/** The "book" action: look up, validate, then Transaction.CreateOrUpdate. */
export async function bookTrade(form: FormData, nowMs = Date.now()): Promise<BookResult> {
  const get = (k: string) => String(form.get(k) ?? "");
  const values = {
    portfolioId: get("portfolioId"),
    identifier: get("identifier"),
    side: get("side"),
    quantity: get("quantity"),
    price: get("price"),
    tradeDate: get("tradeDate"),
    settleDate: get("settleDate"),
  };
  const found = values.identifier.trim() ? await lookupSecurity(values.identifier, nowMs) : undefined;
  const v = validateTrade(values, found?.view);
  const { protos } = await loadPortfolios(nowMs);
  const portfolio = protos.find((p) => idOf(p.getUuid()) === values.portfolioId) ?? (values.portfolioId ? undefined : protos[0]);
  if (!v.ok || !portfolio) {
    return { values, errors: { ...(v.ok ? {} : v.errors), ...(portfolio ? {} : { identifier: "Unknown portfolio." }) } };
  }
  const t = v.trade;
  try {
    const response = await createTransaction(
      createTransactionRequest(
        {
          security: found!.proto,
          portfolio,
          side: t.side,
          quantity: t.quantity,
          price: t.price,
          tradeDate: t.tradeDate,
          settleDate: t.settleDate,
        },
        nowMs
      )
    );
    const [row] = blotterRows([response.getTransactionResponse()!]);
    return { values, booked: { ...row, settleDefaulted: t.settleDefaulted } };
  } catch (e) {
    const code = (e as { code?: number }).code;
    return { values, rejected: { code: STATUS[code ?? -1] ?? String(code), details: message(e) } };
  }
}

