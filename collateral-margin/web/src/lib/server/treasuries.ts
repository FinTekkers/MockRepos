/**
 * MockRepos collateral-margin: adapted from yield-curve's treasuries.ts.
 * Kept: toTreasury, priceDate, loadTreasuries, loadPrices (now a uuid ->
 * clean price map). New: the agreement and haircut files and the page load,
 * loadMarginPage, which values every counterparty's pool on both dates.
 *
 * The page's server load: the Treasuries (bills, notes, bonds) from
 * Security.Search and every price on each margin date from Price.Search;
 * the illustrative agreements and haircut schedule from data/. All the
 * margin maths ($lib/margin) runs here, on the server, and the page gets
 * plain decimal strings.
 *
 * Extend here: more dates (add to MARGIN_DATES and record), live exposures
 * from a risk system, or a JSON endpoint serving the calls to other apps.
 */
import {
  ProductTypeProto,
  UUID,
  decimalString,
  timestampMillis,
  type PriceProtoT,
  type SecurityProtoT,
} from "../../../../shared/ledger";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareDays, evaluate } from "../margin/margin";
import type { Agreement, HaircutSchedule, Kind, MarginPageData, Treasury } from "../margin/types";
import {
  PRODUCT_TYPES,
  defaultSearches,
  pricesOnDateRequest,
  productTypeSearchRequest,
  rejectIncomplete,
  type Searches,
} from "./grpc";

/** The recorded margin dates, newest first: FedInvest closes on Wed 25 Nov
 * 2026 and the week before. (FedInvest end-of-day prices stop after 25 Nov.) */
export const MARGIN_DATES = ["2026-11-25", "2026-11-18"] as const;

/** data/ (agreements.json, haircuts.json): MOCK_DATA_DIR, else the project's data/. */
export const DATA_DIR = process.env.MOCK_DATA_DIR ?? fileURLToPath(new URL("../../../../data", import.meta.url));

export function loadAgreements(dir = DATA_DIR): Agreement[] {
  return (JSON.parse(readFileSync(join(dir, "agreements.json"), "utf8")) as { counterparties: Agreement[] }).counterparties;
}

export function loadHaircuts(dir = DATA_DIR): HaircutSchedule {
  return (JSON.parse(readFileSync(join(dir, "haircuts.json"), "utf8")) as { schedule: HaircutSchedule }).schedule;
}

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

/** Every price of a known security stamped on `date`: uuid -> clean price string. */
export async function loadPrices(
  date: string,
  known: Set<string>,
  searches: Searches = defaultSearches()
): Promise<Map<string, string>> {
  const responses = await searches.price(pricesOnDateRequest(date));
  const prices = new Map<string, string>();
  for (const r of responses) {
    rejectIncomplete(r);
    for (const p of r.getPriceResponseList()) {
      const uuid = UUID.fromUUIDProto(p.getSecurity()?.getUuid())?.toString();
      const price = decimalString(p.getPrice());
      if (uuid && known.has(uuid) && priceDate(p) === date && price && Number(price) > 0) {
        prices.set(uuid, price);
      }
    }
  }
  return prices;
}

export async function loadMarginPage(
  searches: Searches = defaultSearches(),
  dates: readonly string[] = MARGIN_DATES,
  dir = DATA_DIR
): Promise<MarginPageData> {
  try {
    const agreements = loadAgreements(dir);
    const haircuts = loadHaircuts(dir);
    const securities = await loadTreasuries(searches);
    const byCusip = new Map(securities.map((s) => [s.cusip, s]));
    const known = new Set(securities.map((s) => s.uuid));
    const prices = await Promise.all(dates.map((d) => loadPrices(d, known, searches)));
    const days = dates.map((d, i) => agreements.map((a) => evaluate(a, d, byCusip, prices[i], haircuts)));
    const changes = days.length > 1 ? days[0].map((later, k) => compareDays(days[1][k], later)) : [];
    return { dates: [...dates], days, changes, haircuts };
  } catch (e) {
    return { dates: [], days: [], changes: [], haircuts: { bill: [], note: [], bond: [] }, error: e instanceof Error ? e.message : String(e) };
  }
}
