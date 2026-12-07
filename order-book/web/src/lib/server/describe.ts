// One-line summaries of engine events for the page's flash message.
import { formatPrice } from "$lib/engine/price";
import type { EngineEvent } from "$lib/engine/types";

/** "Filled 300 @ 100.10, 200 @ 100.10; Resting 100 @ 100.11." */
export function describeEvents(events: EngineEvent[]): string {
  const parts: string[] = [];
  const fills = events.flatMap((e) =>
    e.type === "trade" ? [`${e.trade.qty} @ ${formatPrice(e.trade.price)}`] : [],
  );
  if (fills.length) parts.push(`Filled ${fills.join(", ")}`);
  for (const e of events) {
    if (e.type === "rejected") parts.push(`Rejected: ${e.reason}`);
    if (e.type === "rested") parts.push(`Resting ${e.open} @ ${formatPrice(e.price)}`);
    if (e.type === "cancelled") {
      parts.push(
        e.reason === "market-unfilled"
          ? `${e.qty} unfilled (no more liquidity), cancelled`
          : `Cancelled ${e.qty}`,
      );
    }
  }
  return parts.length ? parts.join("; ") + "." : "No change.";
}
