/**
 * The order book page: the load returns the demo book (depth, BBO, trade
 * tape, your orders); the actions send an order, cancel one, replay more of
 * the synthetic stream, or reset. Each action answers with a one-line
 * summary of what the engine did.
 */
import { fail } from "@sveltejs/kit";
import type { Actions } from "@sveltejs/kit";
import { parsePrice } from "$lib/engine/price";
import type { OrderType, Side } from "$lib/engine/types";
import { describeEvents } from "$lib/server/describe";
import { cancelUserOrder, placeUserOrder, resetDemo, stepStream, view } from "$lib/server/demo";

export const load = () => view();

const QTY_MAX = 1_000_000;

export const actions: Actions = {
  place: async ({ request }) => {
    const data = await request.formData();
    const side = String(data.get("side") ?? "");
    const type = String(data.get("type") ?? "");
    const priceText = String(data.get("price") ?? "");
    const qtyText = String(data.get("qty") ?? "");
    const values = { side, type, price: priceText, qty: qtyText };

    if (side !== "buy" && side !== "sell") return fail(400, { error: "Choose buy or sell.", values });
    if (type !== "limit" && type !== "market") return fail(400, { error: "Choose limit or market.", values });
    const qty = /^\s*\d+\s*$/.test(qtyText) ? Number(qtyText) : NaN;
    if (!Number.isSafeInteger(qty) || qty <= 0 || qty > QTY_MAX) {
      return fail(400, {
        error: `Quantity must be a whole number from 1 to ${QTY_MAX.toLocaleString("en-US")}.`,
        values,
      });
    }
    let price: number | undefined;
    if (type === "limit") {
      const p = parsePrice(priceText);
      if (p === null)
        return fail(400, {
          error: "Limit price must be a positive dollar amount with at most 2 decimals.",
          values,
        });
      price = p;
    }
    const { id, events } = placeUserOrder({ side: side as Side, type: type as OrderType, qty, price });
    return { message: `${id}: ${describeEvents(events)}`, values };
  },

  cancel: async ({ request }) => {
    const data = await request.formData();
    const id = String(data.get("id") ?? "");
    const events = cancelUserOrder(id);
    if (events[0]?.type === "rejected") return fail(400, { error: `${id}: ${events[0].reason}.` });
    return { message: `${id}: ${describeEvents(events)}` };
  },

  step: async ({ request }) => {
    const data = await request.formData();
    const n = Number(data.get("n") ?? 25);
    const applied = stepStream(Number.isSafeInteger(n) && n > 0 ? Math.min(n, 400) : 25);
    return {
      message: applied
        ? `Replayed ${applied} synthetic commands.`
        : "The synthetic stream is used up; reset to start over.",
    };
  },

  reset: async () => {
    resetDemo();
    return { message: "Book reset to the first 300 synthetic commands." };
  },
};
