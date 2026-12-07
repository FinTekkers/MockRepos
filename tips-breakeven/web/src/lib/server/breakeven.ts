/**
 * The page's server load, over gRPC (the mock server by default):
 *
 * 1. Security.Search, three times: PRODUCT_TYPE = TIPS, TREASURY_NOTE and
 *    TREASURY_BOND, each with MATURITY_DATE > the price date, i.e. the
 *    Treasuries still outstanding on that day.
 * 2. Price.Search for every price stamped on the price date (a date_range
 *    of that UTC day, no security filter): FedInvest's end-of-day clean
 *    prices. Prices are matched to the securities by security uuid; other
 *    securities' prices (bills, FRNs) are ignored.
 * 3. The CPI-U NSA series (SERIES_ID CUUR0000SA0) and its monthly levels,
 *    through closes.ts's fetchClosesByIdentifier, for the index ratio.
 *
 * The request builders are exported so scripts/record.ts sends the same
 * requests to the live services. A failed read is reported in `errors`
 * and leaves that part empty; it does not fail the page.
 *
 * Extend here: more price dates (a date picker), or a breakeven history
 * per maturity bucket.
 */
import {
  DateRangeProto,
  FieldProto,
  IdentifierTypeProto,
  PositionFilter,
  PositionFilterOperator,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  UUID,
  ZonedDateTime,
  decimalString,
  localDateString,
  stampOwn,
  timestampMillis,
  type PriceProtoT,
  type QueryPriceRequestProtoT,
  type QuerySecurityRequestProtoT,
  type SecurityProtoT,
} from "../../../../shared/ledger";
import {
  MAX_SEARCH_RESULTS,
  defaultSearches,
  fetchClosesByIdentifier,
  type Searches,
} from "./closes";
import type { Bond, BondKind, BreakevenPageData, Close, PricedBond } from "$lib/breakeven/types";

/** The FedInvest price date: the last full day of end-of-day prices before
 * the loader gap that starts on 27 Nov 2026. */
export const PRICE_DATE = "2026-11-25";
/** BLS series id of CPI-U NSA, the index US TIPS accrue off. */
export const CPI_SERIES_ID = "CUUR0000SA0";

/** ledger-service matches PRODUCT_TYPE on the enum's name. */
export const PRODUCT_TYPES: Record<BondKind, string> = {
  TIPS: "TIPS",
  NOTE: "TREASURY_NOTE",
  BOND: "TREASURY_BOND",
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A local-time Date for an ISO day: the wrapper packs it as a
 * LocalDateProto from its local getters, so the day is right in any TZ. */
const localDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** Treasuries of one product type maturing after `after` ("YYYY-MM-DD"). */
export function securitiesRequest(kind: BondKind, after: string): QuerySecurityRequestProtoT {
  const filter = new PositionFilter();
  filter.addEqualsStringFilter(FieldProto.PRODUCT_TYPE, PRODUCT_TYPES[kind]);
  filter.addFilter(FieldProto.MATURITY_DATE, PositionFilterOperator.MORE_THAN, localDay(after));
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(ZonedDateTime.now().toProto());
  request.setSearchSecurityInput(filter.toProto());
  return request;
}

/** Every price stamped on `date` (00:00:00Z to 23:59:59Z, inclusive). */
export function pricesOnDateRequest(date: string): QueryPriceRequestProtoT {
  const start = Date.parse(`${date}T00:00:00Z`);
  const end = start + 86_399_000;
  const request = new QueryPriceRequestProto();
  stampOwn(request);
  request.setAsOf(ZonedDateTime.now().toProto());
  request.setLimit(MAX_SEARCH_RESULTS);
  const range = new DateRangeProto();
  stampOwn(range);
  range.setStart(ZonedDateTime.from(new Date(start)).toProto());
  range.setEnd(ZonedDateTime.from(new Date(end)).toProto());
  request.setDateRange(range);
  return request;
}

const uuidOf = (s: { getUuid(): any } | undefined) =>
  UUID.fromUUIDProto(s?.getUuid())?.toString() ?? "";

/** The page's view of a Treasury security; null if a field it needs is missing. */
export function bondOf(s: SecurityProtoT, kind: BondKind): Bond | null {
  const cusip = s
    .getIdentifiersList()
    .find((i) => i.getIdentifierType() === IdentifierTypeProto.CUSIP)
    ?.getIdentifierValue();
  const bond = s.getBondDetails();
  const coupon = Number(decimalString(bond?.getCouponRate()) || NaN);
  const maturity = localDateString(bond?.getMaturityDate());
  if (!cusip || !maturity || !Number.isFinite(coupon)) return null;
  const out: Bond = {
    cusip,
    kind,
    coupon,
    maturity,
    datedDate: localDateString(bond?.getDatedDate()) ?? null,
  };
  if (kind === "TIPS") {
    const base = Number(decimalString(s.getTipsExtension()?.getBaseCpi()) || NaN);
    if (!Number.isFinite(base)) return null;
    out.baseCpi = base;
  }
  return out;
}

async function readSecurities(
  searches: Searches,
  kind: BondKind,
  after: string
): Promise<{ uuid: string; bond: Bond }[]> {
  const responses = await searches.security(securitiesRequest(kind, after));
  return responses
    .flatMap((r) => r.getSecurityResponseList())
    .map((s) => ({ uuid: uuidOf(s), bond: bondOf(s, kind) }))
    .filter((x): x is { uuid: string; bond: Bond } => x.bond !== null)
    .sort((a, b) => a.bond.maturity.localeCompare(b.bond.maturity) || a.bond.cusip.localeCompare(b.bond.cusip));
}

/** Clean price by security uuid; throws on a warned or truncated answer. */
async function readPrices(searches: Searches, date: string): Promise<Map<string, number>> {
  const responses = await searches.price(pricesOnDateRequest(date));
  const out = new Map<string, number>();
  for (const r of responses) {
    const summary = r.getErrorsOrWarnings();
    if (r.getTruncated() || summary?.getErrorsList().length || summary?.getWarningsList().length) {
      throw new Error(`Price search for ${date} came back incomplete`);
    }
    for (const p of r.getPriceResponseList() as PriceProtoT[]) {
      const value = Number(decimalString(p.getPrice()) || NaN);
      if (!Number.isFinite(value)) continue;
      const day = new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10);
      if (day === date) out.set(uuidOf(p.getSecurity()), value);
    }
  }
  return out;
}

function priced(list: { uuid: string; bond: Bond }[], prices: Map<string, number>) {
  const withPrice: PricedBond[] = [];
  let missing = 0;
  for (const { uuid, bond } of list) {
    const price = prices.get(uuid);
    if (price === undefined) missing++;
    else withPrice.push({ ...bond, price });
  }
  return { withPrice, missing };
}

export async function loadBreakeven(
  searches: Searches = defaultSearches(),
  priceDate = PRICE_DATE
): Promise<BreakevenPageData> {
  const errors: string[] = [];
  const guard = async <T>(what: string, fallback: T, p: Promise<T>): Promise<T> => {
    try {
      return await p;
    } catch (e) {
      errors.push(`${what}: ${message(e)}`);
      return fallback;
    }
  };
  const [tips, notes, bonds, prices, cpi] = await Promise.all([
    guard("TIPS", [], readSecurities(searches, "TIPS", priceDate)),
    guard("Notes", [], readSecurities(searches, "NOTE", priceDate)),
    guard("Bonds", [], readSecurities(searches, "BOND", priceDate)),
    guard("Prices", new Map<string, number>(), readPrices(searches, priceDate)),
    guard(
      "CPI-U",
      [] as Close[],
      fetchClosesByIdentifier(CPI_SERIES_ID, IdentifierTypeProto.SERIES_ID, searches)
    ),
  ]);
  const t = priced(tips, prices);
  const n = priced(
    [...notes, ...bonds].sort((a, b) => a.bond.maturity.localeCompare(b.bond.maturity)),
    prices
  );
  return {
    priceDate,
    // valuation-service values FedInvest prices for settlement on the price
    // date itself; see README "Settlement".
    settlement: priceDate,
    tips: t.withPrice,
    nominals: n.withPrice,
    cpi,
    unpriced: { tips: t.missing, nominals: n.missing },
    errors,
  };
}
