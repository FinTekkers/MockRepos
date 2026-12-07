// Test helper: the recorded data/ as the page sees it, read straight from
// the files (decoded with the same toTreasury the server load uses), so the
// logic tests need no server.
import { UUID, decimalString, type PriceProtoT } from "../../../shared/ledger";
import { loadStore } from "../../../mock-services/src/store";
import { priceDate, toTreasury } from "$lib/server/treasuries";
import type { CurveDate, Treasury } from "$lib/curve/types";

const store = loadStore();
export const securities: Treasury[] = store.securities.map((s) => toTreasury(s)!).filter(Boolean);

export function curveDate(date: string): CurveDate {
  const quotes = store.prices
    .filter((p: PriceProtoT) => priceDate(p) === date)
    .map((p) => ({
      uuid: UUID.fromUUIDProto(p.getSecurity()?.getUuid())!.toString(),
      price: Number(decimalString(p.getPrice())),
    }));
  return { date, quotes };
}

export const byCusip = (cusip: string) => {
  const s = securities.find((t) => t.cusip === cusip);
  if (!s) throw new Error(`no ${cusip}`);
  return s;
};
