/**
 * The page's server load: the nominal Treasuries (bills, notes, bonds) from
 * Security.Search and every price on the ladder date from Price.Search,
 * turned into plain objects for $lib/ladder. The ladder maths runs in the
 * browser, so changing an input needs no round trip.
 *
 * MockRepos bond-ladder: copied from yield-curve's treasuries.ts; the two
 * curve dates became one LADDER_DATE and loadCurvePage became
 * loadLadderPage. toTreasury, priceDate, loadTreasuries and loadPrices are
 * unchanged.
 *
 * Extend here: a date picker (record more dates), TIPS (inflation-indexed
 * rungs), or a JSON endpoint that builds ladders for other apps.
 */
import {
  ProductTypeProto,
  UUID,
  decimalString,
  timestampMillis,
  type PriceProtoT,
  type SecurityProtoT,
} from "../../../../shared/ledger";
import type { CurveDate, Kind, LadderPageData, Treasury } from "../curve/types";
import {
  PRODUCT_TYPES,
  defaultSearches,
  pricesOnDateRequest,
  productTypeSearchRequest,
  rejectIncomplete,
  type Searches,
} from "./grpc";

/** The ladder's price date: FedInvest closes on Wed 25 Nov 2026, the last
 * complete day (FedInvest end-of-day prices stop after 25 Nov). */
export const LADDER_DATE = "2026-11-25";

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

export async function loadLadderPage(
  searches: Searches = defaultSearches(),
  date: string = LADDER_DATE
): Promise<LadderPageData> {
  try {
    const securities = await loadTreasuries(searches);
    const prices = await loadPrices(date, new Set(securities.map((s) => s.uuid)), searches);
    return { date, securities, quotes: prices.quotes };
  } catch (e) {
    return { date, securities: [], quotes: [], error: e instanceof Error ? e.message : String(e) };
  }
}
