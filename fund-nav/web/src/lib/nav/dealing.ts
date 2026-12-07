// Forward pricing and swing pricing for subscriptions and redemptions.
//
// Forward pricing: an order is dealt at the NAV per share struck at the next
// valuation point after it arrives, so nobody can trade on a known price.
// Here the valuation point is each NAV date's close; an order received on a
// NAV date before the cut-off (12:00 local) deals at that day's NAV, and one
// received at or after the cut-off, or on a day with no NAV (weekend,
// holiday), deals at the next NAV date.
//
// Swing pricing (optional): when a day's net flow is large against NAV, the
// dealing price moves by the swing factor so the trading investors, not the
// ones who stay, bear the estimated cost of buying or selling the assets.
// Extend here: partial swing tiers, dilution levies, anti-dilution
// adjustments by asset class, notice periods and gates.
import type { Order, SwingTerms } from "./types";
import { Dec, ZERO, perShare, type Dec as D } from "./money";

/** The NAV date an order deals at, or undefined if no NAV date in `navDates` (sorted) is late enough. */
export function dealingDate(order: Order, navDates: string[], cutoff: string): string | undefined {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(order.receivedAt);
  if (!m) throw new Error(`order ${order.id}: receivedAt must be YYYY-MM-DDTHH:MM`);
  const [, day, time] = m;
  if (navDates.includes(day) && time < cutoff) return day;
  return navDates.find((d) => d > day);
}

export interface SwingDecision {
  price: D;
  swung: "up" | "down" | null;
  /** Net flow / NAV at the unswung price. */
  netFlowRatio: D;
}

/**
 * The dealing price for one NAV date. netFlow is subscriptions minus
 * redemptions, both valued at the unswung NAV per share. With no swing terms
 * (or a zero NAV) the price is the NAV per share.
 */
export function swingPrice(navPerShare: D, netFlow: D, nav: D, swing: SwingTerms | null): SwingDecision {
  const netFlowRatio = nav.isZero() ? ZERO : netFlow.div(nav);
  if (!swing) return { price: navPerShare, swung: null, netFlowRatio };
  const threshold = new Dec(swing.threshold);
  if (netFlowRatio.abs().lte(threshold) || netFlow.isZero()) return { price: navPerShare, swung: null, netFlowRatio };
  const up = netFlow.gt(0);
  const factor = new Dec(swing.factor);
  return {
    price: perShare(navPerShare.mul(up ? new Dec(1).plus(factor) : new Dec(1).minus(factor))),
    swung: up ? "up" : "down",
    netFlowRatio,
  };
}
