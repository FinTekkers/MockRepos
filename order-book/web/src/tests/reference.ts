/**
 * A deliberately naive second matcher, written independently of
 * $lib/engine/engine.ts, used as the cross-check in reference.test.ts.
 *
 * No price levels, no queues: just a flat list of resting orders. For each
 * incoming order it repeatedly scans the whole list for the best crossing
 * order by (price, then arrival counter) and trades against it. Slow and
 * obvious, so a bug in the engine's level/queue bookkeeping shows up as a
 * difference in trades or in the final book.
 */
import type { Command } from "$lib/engine/types";

interface Rest {
  id: string;
  side: "buy" | "sell";
  price: number;
  open: number;
  arrival: number;
}

export interface RefTrade {
  price: number;
  qty: number;
  buy: string;
  sell: string;
}

export function referenceRun(commands: readonly Command[]): {
  trades: RefTrade[];
  book: { id: string; side: string; price: number; open: number }[];
} {
  const resting: Rest[] = [];
  const seen = new Set<string>();
  const trades: RefTrade[] = [];
  let arrival = 0;

  const take = (id: string, side: "buy" | "sell", limit: number | null, qty: number): number => {
    let left = qty;
    for (;;) {
      if (left === 0) return 0;
      let best: Rest | null = null;
      for (const r of resting) {
        if (r.side === side) continue;
        if (limit !== null && (side === "buy" ? r.price > limit : r.price < limit)) continue;
        if (
          !best ||
          (side === "buy" ? r.price < best.price : r.price > best.price) ||
          (r.price === best.price && r.arrival < best.arrival)
        ) {
          best = r;
        }
      }
      if (!best) return left;
      const q = Math.min(left, best.open);
      trades.push({
        price: best.price,
        qty: q,
        buy: side === "buy" ? id : best.id,
        sell: side === "sell" ? id : best.id,
      });
      left -= q;
      best.open -= q;
      if (best.open === 0) resting.splice(resting.indexOf(best), 1);
    }
  };

  for (const c of commands) {
    if (c.op === "new") {
      const o = c.order;
      if (seen.has(o.id) || !(o.qty > 0) || (o.type === "limit" && !(Number(o.price) > 0))) continue;
      seen.add(o.id);
      const left = take(o.id, o.side, o.type === "limit" ? (o.price as number) : null, o.qty);
      if (left > 0 && o.type === "limit") {
        resting.push({ id: o.id, side: o.side, price: o.price as number, open: left, arrival: ++arrival });
      }
    } else if (c.op === "cancel") {
      const i = resting.findIndex((r) => r.id === c.id);
      if (i >= 0) resting.splice(i, 1);
    } else {
      const r = resting.find((x) => x.id === c.id);
      if (!r || !(c.qty > 0)) continue;
      const price = c.price ?? r.price;
      if (price === r.price && c.qty <= r.open) {
        r.open = c.qty; // keeps its arrival counter
        continue;
      }
      resting.splice(resting.indexOf(r), 1);
      const left = take(r.id, r.side, price, c.qty);
      if (left > 0) resting.push({ id: r.id, side: r.side, price, open: left, arrival: ++arrival });
    }
  }

  const book = resting
    .slice()
    .sort((a, b) =>
      a.side !== b.side
        ? a.side === "buy"
          ? -1
          : 1
        : a.price !== b.price
          ? a.side === "buy"
            ? b.price - a.price
            : a.price - b.price
          : a.arrival - b.arrival,
    )
    .map(({ id, side, price, open }) => ({ id, side, price, open }));
  return { trades, book };
}
