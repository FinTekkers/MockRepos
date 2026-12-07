/**
 * The page's server load: the CPI-U NSA series (SERIES_ID CUUR0000SA0)
 * found with Security.Search, then every monthly level with Price.Search
 * (closes.ts's fetchClosesByIdentifier, which reads the whole history in
 * windows under the service's row cap). The calculator itself runs in the
 * browser ($lib/cpi/calc), so changing the form needs no round trip.
 *
 * Extend here: other BLS series (CPI-U SA CUSR0000SA0, core CUUR0000SA0L1E
 * are on the same service), picked by SERIES_ID.
 */
import { IdentifierTypeProto } from "../../../../shared/ledger";
import { defaultSearches, fetchClosesByIdentifier, type Searches } from "./closes";
import { monthsFromCloses, missingMonths } from "../cpi/calc";
import type { CpiPageData } from "../cpi/types";

/** BLS series id of CPI-U, all items, US city average, not seasonally adjusted. */
export const CPI_SERIES_ID = "CUUR0000SA0";

export async function loadCpi(
  searches: Searches = defaultSearches(),
  seriesId = CPI_SERIES_ID
): Promise<CpiPageData> {
  try {
    const closes = await fetchClosesByIdentifier(seriesId, IdentifierTypeProto.SERIES_ID, searches);
    const months = monthsFromCloses(closes);
    if (!months.length) return { seriesId, months, gaps: [], error: `No CPI series ${seriesId}` };
    return { seriesId, months, gaps: missingMonths(months) };
  } catch (e) {
    return { seriesId, months: [], gaps: [], error: e instanceof Error ? e.message : String(e) };
  }
}
