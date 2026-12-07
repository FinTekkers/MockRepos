/**
 * The page's server load:
 * 1. Security.Search by ISIN: the CoreWeave 9.25% 2030 notes;
 * 2. Price.Search by SECURITY_ID over HISTORY_FROM..HISTORY_TO: its iFAST closes;
 * 3. Security.Search by PRODUCT_TYPE (TBILL, TREASURY_NOTE, TREASURY_BOND);
 * 4. Price.Search for every price on each bond close date (FedInvest).
 * It returns plain objects; $lib/spread does the maths in the browser.
 *
 * toTreasury / localDate / priceDate are copied from yield-curve's
 * treasuries.ts unchanged.
 *
 * Extend here: another bond (BOND_ISIN), a longer window, or a JSON
 * endpoint serving the spread history to other apps.
 */
import {
  ProductTypeProto,
  UUID,
  decimalString,
  timestampMillis,
  type PriceProtoT,
  type SecurityProtoT,
} from "../../../../shared/ledger";
import type { BondClose, CorporateBond, CurveDate, Kind, SpreadPageData, Treasury } from "../curve/types";
import {
  PRODUCT_TYPES,
  defaultSearches,
  isinSearchRequest,
  pricesOnDateRequest,
  productTypeSearchRequest,
  rejectIncomplete,
  securityPricesRequest,
  type Searches,
} from "./grpc";

/** CoreWeave, Inc. 9.25% Senior Notes due 1 Jun 2030 (Reg S ISIN). */
export const BOND_ISIN = "USU2069EAA83";
/** The history window. The bond's iFAST closes start 27 Aug 2026; FedInvest
 * end-of-day Treasury prices in FinTekkers are complete only up to 25 Nov 2026. */
export const HISTORY_FROM = "2026-08-01";
export const HISTORY_TO = "2026-11-25";

const KIND: Record<number, Kind> = {
  [ProductTypeProto.TBILL]: "bill",
  [ProductTypeProto.TREASURY_NOTE]: "note",
  [ProductTypeProto.TREASURY_BOND]: "bond",
};

type LocalDate = { getYear(): number; getMonth(): number; getDay(): number } | undefined;
const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d: LocalDate) =>
  d && d.getYear() ? `${d.getYear()}-${pad(d.getMonth())}-${pad(d.getDay())}` : "";

/** A SecurityProto as a Treasury, or null if it is not a usable nominal one. */
export function toTreasury(s: SecurityProtoT): Treasury | null {
  const kind = KIND[s.getProductType()];
  const bond = s.getBondDetails();
  const uuid = UUID.fromUUIDProto(s.getUuid())?.toString();
  if (!kind || !bond || !uuid) return null;
  const maturityDate = localDate(bond.getMaturityDate());
  const issueDate = localDate(bond.getIssueDate());
  if (!maturityDate || !issueDate) return null;
  const cusip =
    s.getIdentifiersList().find((i) => i.getIdentifierType() === 3)?.getIdentifierValue() ?? "";
  return {
    uuid,
    cusip,
    kind,
    coupon: kind === "bill" ? 0 : Number(decimalString(bond.getCouponRate()) || 0),
    issueDate,
    datedDate: localDate(bond.getDatedDate()) || issueDate,
    maturityDate,
  };
}

/** A SecurityProto as a fixed-coupon CorporateBond, or null. */
export function toCorporateBond(s: SecurityProtoT): CorporateBond | null {
  const bond = s.getBondDetails();
  const uuid = UUID.fromUUIDProto(s.getUuid())?.toString();
  if (!bond || !uuid || s.getProductType() !== ProductTypeProto.CORP_BOND) return null;
  const maturityDate = localDate(bond.getMaturityDate());
  const datedDate = localDate(bond.getDatedDate()) || localDate(bond.getIssueDate());
  const coupon = Number(decimalString(bond.getCouponRate()));
  if (!maturityDate || !datedDate || !(coupon > 0)) return null;
  return {
    uuid,
    isin: s.getIdentifiersList().find((i) => i.getIdentifierType() === 2)?.getIdentifierValue() ?? "",
    name: s.getDescription(),
    issuer: s.getIssuerName(),
    coupon,
    datedDate,
    maturityDate,
    faceValue: Number(decimalString(bond.getFaceValue()) || 100),
  };
}

/** The UTC day a price is stamped on. */
export const priceDate = (p: PriceProtoT) =>
  new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10);

export async function loadBond(searches: Searches): Promise<CorporateBond> {
  const found = (await searches.security(isinSearchRequest(BOND_ISIN))).flatMap((r) =>
    r.getSecurityResponseList()
  );
  const bond = found.map(toCorporateBond).find((b) => b !== null);
  if (!bond) throw new Error(`No fixed-coupon corporate bond with ISIN ${BOND_ISIN}`);
  return bond;
}

/** The bond's closes in the window, oldest first, one per day (the first seen). */
export async function loadCloses(uuid: string, searches: Searches): Promise<BondClose[]> {
  const responses = await searches.price(securityPricesRequest(uuid, HISTORY_FROM, HISTORY_TO));
  const byDate = new Map<string, number>();
  for (const r of responses) {
    rejectIncomplete(r);
    for (const p of r.getPriceResponseList()) {
      const price = Number(decimalString(p.getPrice()));
      const date = priceDate(p);
      if (price > 0 && !byDate.has(date)) byDate.set(date, price);
    }
  }
  return [...byDate.entries()].map(([date, price]) => ({ date, price })).sort((a, b) => a.date.localeCompare(b.date));
}

export async function loadTreasuries(searches: Searches): Promise<Treasury[]> {
  const byUuid = new Map<string, Treasury>();
  for (const type of PRODUCT_TYPES) {
    const responses = await searches.security(productTypeSearchRequest(type));
    for (const s of responses.flatMap((r) => r.getSecurityResponseList())) {
      const t = toTreasury(s);
      if (t) byUuid.set(t.uuid, t);
    }
  }
  return [...byUuid.values()];
}

/** Every price of a known Treasury stamped on `date`. */
export async function loadPrices(date: string, known: Set<string>, searches: Searches): Promise<CurveDate> {
  const responses = await searches.price(pricesOnDateRequest(date));
  const quotes: CurveDate["quotes"] = [];
  for (const r of responses) {
    rejectIncomplete(r);
    for (const p of r.getPriceResponseList()) {
      const uuid = UUID.fromUUIDProto(p.getSecurity()?.getUuid())?.toString();
      const price = Number(decimalString(p.getPrice()));
      if (uuid && known.has(uuid) && priceDate(p) === date && price > 0) quotes.push({ uuid, price });
    }
  }
  return { date, quotes };
}

export async function loadSpreadPage(searches: Searches = defaultSearches()): Promise<SpreadPageData> {
  try {
    const bond = await loadBond(searches);
    const closes = await loadCloses(bond.uuid, searches);
    const securities = await loadTreasuries(searches);
    const known = new Set(securities.map((s) => s.uuid));
    const dates = await Promise.all(closes.map((c) => loadPrices(c.date, known, searches)));
    return { bond, closes, securities, dates };
  } catch (e) {
    return { bond: null, closes: [], securities: [], dates: [], error: e instanceof Error ? e.message : String(e) };
  }
}
