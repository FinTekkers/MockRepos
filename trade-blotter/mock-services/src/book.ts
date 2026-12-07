/**
 * The mock ledger's book arithmetic, as plain functions over
 * TransactionProto: exact decimal sums, each (portfolio, security)'s net
 * quantity, and the SELL check ledger-service runs before it writes.
 *
 * Extend here: cost basis (FIFO tax lots), cash impact children, trade-date
 * vs settle-date positions, cancellations (is_cancelled).
 *
 * Quantities are exact: DecimalValueProto decodes to a bigint unscaled
 * value and a scale (ledger-models' CompactDecimal), and sums align scales,
 * so 0.1 + 0.2 is 0.3. Direction is ledger-service's: BUY +1, SELL -1
 * (TransactionType.getDirectionMultiplier); this starter books only those
 * two types.
 */
import {
  TransactionTypeProto,
  UUID,
  decodeDecimal,
  isoOfLocalDate,
  toCanonicalString,
  type SecurityProto,
  type TransactionProto,
} from "../../shared/ledger";

export interface Dec {
  unscaled: bigint;
  scale: number;
}

export const ZERO: Dec = { unscaled: 0n, scale: 0 };

function rescale(d: Dec, scale: number): bigint {
  return d.unscaled * 10n ** BigInt(scale - d.scale);
}

export function addDec(a: Dec, b: Dec): Dec {
  const scale = Math.max(a.scale, b.scale);
  return { unscaled: rescale(a, scale) + rescale(b, scale), scale };
}

export function negDec(a: Dec): Dec {
  return { unscaled: -a.unscaled, scale: a.scale };
}

/** -1, 0 or 1 as a < b, a = b, a > b. */
export function cmpDec(a: Dec, b: Dec): number {
  const scale = Math.max(a.scale, b.scale);
  const x = rescale(a, scale);
  const y = rescale(b, scale);
  return x < y ? -1 : x > y ? 1 : 0;
}

export const decString = (d: Dec) => toCanonicalString(d);

/** BUY +1, SELL -1; other types are not booked by this starter. */
export function direction(type: number): 1 | -1 {
  if (type === TransactionTypeProto.BUY) return 1;
  if (type === TransactionTypeProto.SELL) return -1;
  throw new Error(`transaction type ${type} is not supported by the mock book (BUY and SELL only)`);
}

const idOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString() ?? "";

/** The quantity times its type's direction. */
export function directedQuantity(t: TransactionProto): Dec {
  const q = decodeDecimal(t.getQuantity()!);
  return direction(t.getTransactionType()) === 1 ? q : negDec(q);
}

export interface NetPosition {
  portfolioId: string;
  portfolioName: string;
  securityId: string;
  security: SecurityProto;
  quantity: Dec;
  trades: number;
}

export interface BookFilter {
  portfolioName?: string;
  portfolioId?: string;
  /** Inclusive, ISO date: only trades dated on or before it. */
  tradeDateOnOrBefore?: string;
  /** Inclusive, ms: only transactions whose as_of is at or before it. */
  asOfMs?: number;
}

/**
 * Net quantity per (portfolio, security), in the order each pair was first
 * booked. A pair whose trades net to zero stays, with quantity 0 (a closed
 * position), as a transaction-type position does.
 */
export function netPositions(
  transactions: TransactionProto[],
  filter: BookFilter = {},
  asOfOf: (t: TransactionProto) => number = () => -Infinity
): NetPosition[] {
  const out = new Map<string, NetPosition>();
  for (const t of transactions) {
    const portfolio = t.getPortfolio();
    const portfolioId = idOf(portfolio?.getUuid());
    const portfolioName = portfolio?.getPortfolioName() ?? "";
    if (filter.portfolioName !== undefined && portfolioName !== filter.portfolioName) continue;
    if (filter.portfolioId !== undefined && portfolioId !== filter.portfolioId) continue;
    if (filter.tradeDateOnOrBefore !== undefined && isoOfLocalDate(t.getTradeDate()) > filter.tradeDateOnOrBefore) {
      continue;
    }
    if (filter.asOfMs !== undefined && asOfOf(t) > filter.asOfMs) continue;
    const securityId = idOf(t.getSecurity()?.getUuid());
    const key = `${portfolioId}|${securityId}`;
    const row = out.get(key) ?? {
      portfolioId,
      portfolioName,
      securityId,
      security: t.getSecurity()!,
      quantity: ZERO,
      trades: 0,
    };
    row.quantity = addDec(row.quantity, directedQuantity(t));
    row.trades += 1;
    out.set(key, row);
  }
  return [...out.values()];
}

/**
 * ledger-service's pre-write SELL check (TaxLotCalculator): a SELL for more
 * than the pair's net quantity fails with this message
 * (TransactionErrorNoLotsToReduce, FAILED_PRECONDITION). Returns the
 * message, or undefined when the trade may be booked.
 */
export function sellShortfall(book: TransactionProto[], t: TransactionProto): string | undefined {
  if (t.getTransactionType() !== TransactionTypeProto.SELL) return undefined;
  const portfolioId = idOf(t.getPortfolio()?.getUuid());
  const securityId = idOf(t.getSecurity()?.getUuid());
  const held = netPositions(book, { portfolioId }).find((p) => p.securityId === securityId);
  const available = held && cmpDec(held.quantity, ZERO) > 0 ? held.quantity : ZERO;
  const quantity = decodeDecimal(t.getQuantity()!);
  if (cmpDec(quantity, available) <= 0) return undefined;
  return (
    `A sell transaction was created but there are no tax lots to reduce. ` +
    `Trying to close quantity of ${decString(quantity)} and ${decString(available)} available. ` +
    `Portfolio: ${t.getPortfolio()?.getPortfolioName()}, Security ${securityId}`
  );
}
