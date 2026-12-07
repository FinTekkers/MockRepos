/**
 * The page's server load: every recorded SOFR fixing, read over gRPC from
 * the mock server (Security.Search by SERIES_ID "SOFR", then Price.Search
 * by SECURITY_ID, as closes.ts does). The compounding, averages and index
 * run in the browser with $lib/sofr, so changing the period or convention
 * needs no round trip.
 *
 * Extend here: EFFR or Term SOFR series, or a JSON endpoint that serves a
 * compounded rate for a period to other apps.
 */
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import type { SofrPageData } from "../sofr/types";

/** The SOFR series' SERIES_ID (product type SOFR_SERIES = 35, percent). */
export const SOFR_ID = "SOFR";

export async function loadSofr(searches: Searches = defaultSearches()): Promise<SofrPageData> {
  try {
    const fixings = await fetchClosesByIdentifier(SOFR_ID, IdentifierTypeProto.SERIES_ID, searches);
    if (!fixings.length) return { fixings, error: "No SOFR series found" };
    return { fixings };
  } catch (e) {
    return { fixings: [], error: e instanceof Error ? e.message : String(e) };
  }
}
