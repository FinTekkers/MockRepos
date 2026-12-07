/**
 * The page's server load, over gRPC from the mock server:
 *
 * - each Treasury FRN by IDENTIFIER (CUSIP) with Security.Search, read
 *   into a plain Frn (dated/issue/maturity date, spread, face);
 * - the 13-week bill auction high rates: Security.Search by SERIES_ID
 *   "UST_13W_HIGH_DISCOUNT_RATE" (product type T_BILL_13_WEEK_SERIES),
 *   then Price.Search by SECURITY_ID (closes.ts), percent → decimal.
 *
 * The page computes coupons in the browser with $lib/frn, so changing the
 * FRN or the as-of date needs no round trip. A failed read is reported and
 * the rest still loads.
 *
 * Extend here: find FRNs by product type rather than a CUSIP list once the
 * Security.Search filter is wired (and mocked), or add the reopening
 * history (bond_details.issuance_info).
 */
import { IdentifierTypeProto, decimalString, type SecurityProtoT } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, securitySearchRequest, type Searches } from "./closes";
import type { Fixing, Frn, FrnPageData } from "../frn/types";

export type { FrnPageData } from "../frn/types";

/** The Treasury FRNs outstanding on 7 Dec 2026, oldest first (CUSIPs). */
export const FRN_CUSIPS = [
  "91282CMJ7",
  "91282CMX6",
  "91282CNQ0",
  "91282CPG0",
  "91282CPX3",
  "91282CQM6",
  "91282CRD5",
  "91282CRS2",
] as const;

/** The 13-week bill auction high rate series' SERIES_ID (percent). */
export const INDEX_ID = "UST_13W_HIGH_DISCOUNT_RATE";

/** ledger-models ProductTypeProto values used here. */
export const TREASURY_FRN = 5;
export const T_BILL_13_WEEK_SERIES = 36;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type LocalDate = { getYear(): number; getMonth(): number; getDay(): number } | undefined;
const pad = (n: number) => String(n).padStart(2, "0");
function isoDate(d: LocalDate, what: string): string {
  if (!d || !d.getYear()) throw new Error(`FRN has no ${what}`);
  return `${d.getYear()}-${pad(d.getMonth())}-${pad(d.getDay())}`;
}

function decimal(x: Parameters<typeof decimalString>[0] | undefined, what: string): number {
  const s = decimalString(x);
  if (!s) throw new Error(`FRN has no ${what}`);
  return Number(s);
}

/** A TREASURY_FRN SecurityProto as a plain Frn. The recorded spread is in
 * percent (0.159 = 15.9 bp); Frn.spread is decimal. */
export function frnFromProto(cusip: string, s: SecurityProtoT): Frn {
  if (s.getProductType() !== TREASURY_FRN) {
    throw new Error(`${cusip} is product type ${s.getProductType()}, not TREASURY_FRN`);
  }
  const b = s.getBondDetails();
  if (!b) throw new Error(`${cusip} has no bond_details`);
  return {
    cusip,
    datedDate: isoDate(b.getDatedDate(), "dated date"),
    issueDate: isoDate(b.getIssueDate(), "issue date"),
    maturityDate: isoDate(b.getMaturityDate(), "maturity date"),
    // toPrecision drops the binary noise of ÷100 (0.038 / 100 → 0.00038).
    spread: Number((decimal(s.getFrnExtension()?.getSpread(), "frn_extension.spread") / 100).toPrecision(12)),
    faceValue: decimal(b.getFaceValue(), "face value"),
  };
}

export async function fetchFrn(cusip: string, searches: Searches): Promise<Frn> {
  const responses = await searches.security(securitySearchRequest(cusip, IdentifierTypeProto.CUSIP));
  const found = responses.flatMap((r) => r.getSecurityResponseList());
  if (found.length !== 1) throw new Error(`${cusip}: expected 1 security, got ${found.length}`);
  return frnFromProto(cusip, found[0]);
}

export async function fetchFixings(searches: Searches): Promise<Fixing[]> {
  const closes = await fetchClosesByIdentifier(INDEX_ID, IdentifierTypeProto.SERIES_ID, searches);
  return closes.map((c) => ({ date: c.date, discountRate: Number((c.close / 100).toPrecision(12)) }));
}

export async function loadFrns(searches: Searches = defaultSearches()): Promise<FrnPageData> {
  const errors: string[] = [];
  const [frns, fixings] = await Promise.all([
    Promise.all(
      FRN_CUSIPS.map((c) =>
        fetchFrn(c, searches).catch((e) => {
          errors.push(`${c}: ${message(e)}`);
          return null;
        })
      )
    ),
    fetchFixings(searches).catch((e) => {
      errors.push(`${INDEX_ID}: ${message(e)}`);
      return [] as Fixing[];
    }),
  ]);
  return {
    frns: frns.filter((f): f is Frn => f !== null),
    fixings,
    errors,
    latestFixing: fixings.length ? fixings[fixings.length - 1].date : null,
  };
}
