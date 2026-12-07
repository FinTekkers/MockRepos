// Test helpers: the recorded store and trades built with the page's own
// request builder (web/src/lib/server/requests.ts).
import { UUID, type CreateTransactionRequestProto } from "../../shared/ledger";
import { createTransactionRequest } from "../../web/src/lib/server/requests";
import { loadStore, type Store } from "../src/store";

export const NOW = Date.parse("2026-12-07T15:00:00Z");

export const idOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString() ?? "";

export function freshStore(): Store {
  return loadStore();
}

export function securityOf(store: Store, identifier: string) {
  const s = store.securities.find((x) => x.getIdentifiersList().some((i) => i.getIdentifierValue() === identifier));
  if (!s) throw new Error(`no recorded ${identifier}`);
  return s;
}

export function trade(
  store: Store,
  identifier: string,
  side: "BUY" | "SELL",
  quantity: string,
  price: string,
  tradeDate = "2026-12-07",
  settleDate = "2026-12-08",
  nowMs = NOW
): CreateTransactionRequestProto {
  return createTransactionRequest(
    {
      security: securityOf(store, identifier),
      portfolio: store.portfolios[0],
      side,
      quantity,
      price,
      tradeDate,
      settleDate,
    },
    nowMs
  );
}
