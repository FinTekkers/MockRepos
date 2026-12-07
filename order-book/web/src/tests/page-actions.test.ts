// The page's server load and form actions (./routes/+page.server.ts) over
// the in-memory demo book ($lib/server/demo.ts), called in-process.
import { beforeEach, describe, expect, test } from "vitest";
import { actions, load } from "../routes/+page.server";
import { demoEngine, INITIAL_COMMANDS, resetDemo, STREAM } from "$lib/server/demo";
import { replay } from "$lib/engine/engine";
import { formatPrice } from "$lib/engine/price";

type Result = { status?: number; data?: any; message?: string; error?: string };

async function post(action: keyof typeof actions, fields: Record<string, string> = {}): Promise<Result> {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  const request = new Request(`http://localhost/?/${action}`, { method: "POST", body });
  const run = actions[action] as unknown as (e: unknown) => Promise<Result>;
  return run({ request });
}

beforeEach(() => resetDemo());

describe("load", () => {
  test("is the book after the first 300 synthetic commands", () => {
    const v = load();
    const { engine } = replay(STREAM.commands.slice(0, INITIAL_COMMANDS));
    expect(v.cursor).toBe(INITIAL_COMMANDS);
    expect(v.total).toBe(STREAM.commands.length);
    expect(v.ticker).toBe("DEMO");
    expect(v.label).toMatch(/SYNTHETIC/);
    expect(v.bbo).toEqual(engine.bbo());
    expect(v.depth).toEqual(engine.depth(10));
    expect(v.tape[0]).toEqual(engine.trades().at(-1));
    expect(v.tape.length).toBe(25);
    expect(v.yourOrders).toEqual([]);
    expect(() => JSON.stringify(v)).not.toThrow();
  });
});

describe("place", () => {
  test("a buy at the ask lifts it and reports the fill", async () => {
    const ask = load().bbo.ask!;
    const r = await post("place", { side: "buy", type: "limit", price: formatPrice(ask.price), qty: "100" });
    expect(r.message).toBe(`U1: Filled 100 @ ${formatPrice(ask.price)}.`);
    expect(load().yourOrders[0]).toMatchObject({ id: "U1", owner: "you", filled: 100, status: "filled" });
  });

  test("a passive limit rests and shows in the ladder", async () => {
    const r = await post("place", { side: "buy", type: "limit", price: "50.00", qty: "300" });
    expect(r.message).toBe("U1: Resting 300 @ 50.00.");
    expect(demoEngine().depth(Infinity).bids.at(-1)).toEqual({ price: 5000, qty: 300, orders: 1 });
  });

  test("a market sell larger than the bids fills what is there and cancels the rest", async () => {
    const bids = demoEngine()
      .depth(Infinity)
      .bids.reduce((s, l) => s + l.qty, 0);
    const r = await post("place", { side: "sell", type: "market", qty: String(bids + 100) });
    expect(r.message).toMatch(/^U1: Filled .*; 100 unfilled \(no more liquidity\), cancelled\.$/);
    expect(load().bbo.bid).toBeNull();
  });

  test("rejects bad fields with a 400 and leaves the book alone", async () => {
    const cases: [Record<string, string>, string | RegExp][] = [
      [{ side: "hold", type: "limit", price: "1", qty: "1" }, "Choose buy or sell."],
      [{ side: "buy", type: "stop", price: "1", qty: "1" }, "Choose limit or market."],
      [{ side: "buy", type: "limit", price: "100", qty: "0" }, /^Quantity must be/],
      [{ side: "buy", type: "limit", price: "100", qty: "1.5" }, /^Quantity must be/],
      [{ side: "buy", type: "limit", price: "100.001", qty: "100" }, /^Limit price must be/],
      [{ side: "buy", type: "limit", price: "", qty: "100" }, /^Limit price must be/],
    ];
    const before = demoEngine().lastSeq();
    for (const [fields, error] of cases) {
      const r = await post("place", fields);
      expect(r.status).toBe(400);
      expect(r.data.error).toMatch(error);
      expect(r.data.values).toEqual(fields);
    }
    expect(demoEngine().lastSeq()).toBe(before);
  });
});

describe("cancel, step and reset", () => {
  test("cancels your own open order", async () => {
    await post("place", { side: "sell", type: "limit", price: "500.00", qty: "200" });
    expect((await post("cancel", { id: "U1" })).message).toBe("U1: Cancelled 200.");
    expect(load().yourOrders[0].status).toBe("cancelled");
  });

  test("will not cancel a synthetic order or an unknown id", async () => {
    const synthetic = demoEngine().openOrders("buy")[0].id;
    expect((await post("cancel", { id: synthetic })).data.error).toBe(
      `${synthetic}: not one of your orders.`,
    );
    expect((await post("cancel", { id: "U9" })).status).toBe(400);
    expect(demoEngine().order(synthetic)?.status).toBe("open");
  });

  test("step replays more of the stream, then reports when it is used up", async () => {
    expect((await post("step", { n: "25" })).message).toBe("Replayed 25 synthetic commands.");
    expect(load().cursor).toBe(INITIAL_COMMANDS + 25);
    await post("step", { n: "400" });
    expect(load().cursor).toBe(STREAM.commands.length);
    expect((await post("step")).message).toMatch(/used up/);
  });

  test("reset starts over", async () => {
    await post("place", { side: "buy", type: "limit", price: "1.00", qty: "1" });
    await post("step", { n: "50" });
    await post("reset");
    const v = load();
    expect(v.cursor).toBe(INITIAL_COMMANDS);
    expect(v.yourOrders).toEqual([]);
  });
});
