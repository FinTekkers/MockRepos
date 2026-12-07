/**
 * The page's one in-memory book for the demo ticker DEMO (SYNTHETIC data).
 *
 * On start (and on reset) the book is built by replaying the first
 * INITIAL_COMMANDS commands of data/synthetic-orders.json. The page can then
 * replay more of the stream ("step") and send its own orders (owner "you",
 * ids U1, U2, ...). State lives in the SvelteKit server process only; a
 * restart starts over. There is one book for every visitor.
 *
 * Extend here: one book per session, persistence, a websocket feed instead
 * of reloading the page after each action.
 */
import stream from "../../../../data/synthetic-orders.json";
import { MatchingEngine } from "$lib/engine/engine";
import type { Command, EngineEvent, NewOrder, OrderState, Trade, Depth, Bbo } from "$lib/engine/types";

export const INITIAL_COMMANDS = 300;
export const DEPTH_LEVELS = 10;
export const TAPE_LENGTH = 25;

export const STREAM = {
  label: stream.label,
  ticker: stream.ticker,
  commands: stream.commands as Command[],
};

let engine = new MatchingEngine();
let cursor = 0;
let userSeq = 0;

export function resetDemo(initial = INITIAL_COMMANDS): void {
  engine = new MatchingEngine();
  cursor = 0;
  userSeq = 0;
  stepStream(initial);
}

/** Replays the next `n` synthetic commands; returns how many were applied. */
export function stepStream(n: number): number {
  const end = Math.min(STREAM.commands.length, cursor + Math.max(0, n));
  const applied = end - cursor;
  for (; cursor < end; cursor++) engine.apply(STREAM.commands[cursor]);
  return applied;
}

export function placeUserOrder(order: Omit<NewOrder, "id" | "owner">): { id: string; events: EngineEvent[] } {
  const id = `U${++userSeq}`;
  return { id, events: engine.submit({ ...order, id, owner: "you" }) };
}

export function cancelUserOrder(id: string): EngineEvent[] {
  const o = engine.order(id);
  if (!o || o.owner !== "you") {
    return [{ type: "rejected", seq: engine.lastSeq(), orderId: id, reason: "not one of your orders" }];
  }
  return engine.cancel(id);
}

export interface DemoView {
  ticker: string;
  label: string;
  bbo: Bbo;
  depth: Depth;
  /** Newest first. */
  tape: Trade[];
  tradeCount: number;
  yourOrders: OrderState[];
  cursor: number;
  total: number;
}

export function view(): DemoView {
  const trades = engine.trades();
  return {
    ticker: STREAM.ticker,
    label: STREAM.label,
    bbo: engine.bbo(),
    depth: engine.depth(DEPTH_LEVELS),
    tape: trades
      .slice(-TAPE_LENGTH)
      .reverse()
      .map((t) => ({ ...t })),
    tradeCount: trades.length,
    yourOrders: engine
      .allOrders()
      .filter((o) => o.owner === "you")
      .reverse()
      .map((o) => ({ ...o })),
    cursor,
    total: STREAM.commands.length,
  };
}

/** For tests. */
export function demoEngine(): MatchingEngine {
  return engine;
}

resetDemo();
