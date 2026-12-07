// Test helper: the recorded SOFR fixings read straight from data/ (the
// same decoding the mock store uses), as the page's Series.
import { decimalString, timestampMillis } from "../../../shared/ledger";
import { loadStore } from "../../../mock-services/src/store";
import { toSeries } from "$lib/sofr/sofr";

export const closes = loadStore().prices.map((p) => ({
  date: new Date(timestampMillis(p.getAsOf())).toISOString().slice(0, 10),
  close: Number(decimalString(p.getPrice())),
}));
export const series = toSeries(closes);
