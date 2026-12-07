/**
 * The page's server load: the nominal Treasuries (bills, notes, bonds) from
 * Security.Search and every price on each curve date from Price.Search,
 * turned into plain objects for $lib/curve. All the curve maths runs in the
 * browser, so switching date or curve needs no round trip.
 *
 * Extend here: more dates (add to CURVE_DATES and record), TIPS or FRNs
 * (other product types, other pricing), or a JSON endpoint that serves the
 * built curve to other apps.
 */
import {
  ProductTypeProto,
  UUID,
  decimalString,
  timestampMillis,
  type PriceProtoT,
  type SecurityProtoT,
} from "../../../../shared/ledger";
import type { CurveDate, CurvePageData, Kind, Treasury } from "../curve/types";
import {
  PRODUCT_TYPES,
  defaultSearches,
  pricesOnDateRequest,
  productTypeSearchRequest,
  rejectIncomplete,
  type Searches,
} from "./grpc";

/** The recorded curve dates, newest first: FedInvest closes on Wed 25 Nov
 * 2026 and the week before. (FedInvest end-of-day prices stop after 25 Nov.) */
export const CURVE_DATES = ["2026-11-25", "2026-11-18"] as const;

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

/** The UTC day a price is stamped on. */
export const priceDate = (p: PriceProtoT) =>
  new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10);

export async function loadTreasuries(
  searches: Searches = defaultSearches()
): Promise<Treasury[]> {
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

/** Every price of a known security stamped on `date`. */
export async function loadPrices(
  date: string,
  known: Set<string>,
  searches: Searches = defaultSearches()
): Promise<CurveDate> {
  const responses = await searches.price(pricesOnDateRequest(date));
  const quotes: CurveDate["quotes"] = [];
  for (const r of responses) {
    rejectIncomplete(r);
    for (const p of r.getPriceResponseList()) {
      const uuid = UUID.fromUUIDProto(p.getSecurity()?.getUuid())?.toString();
      const price = Number(decimalString(p.getPrice()));
      if (uuid && known.has(uuid) && priceDate(p) === date && price > 0) {
        quotes.push({ uuid, price });
      }
    }
  }
  return { date, quotes };
}

export async function loadCurvePage(
  searches: Searches = defaultSearches(),
  dates: readonly string[] = CURVE_DATES
): Promise<CurvePageData> {
  try {
    const securities = await loadTreasuries(searches);
    const known = new Set(securities.map((s) => s.uuid));
    const loaded = await Promise.all(dates.map((d) => loadPrices(d, known, searches)));
    return { securities, dates: loaded };
  } catch (e) {
    return { securities: [], dates: [], error: e instanceof Error ? e.message : String(e) };
  }
}
