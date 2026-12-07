// Determinism: the same commands give the same events and book, the same
// seed gives the same stream, and data/synthetic-orders.json is exactly the
// default stream (and labelled synthetic).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { replay } from "$lib/engine/engine";
import { DEFAULT_STREAM, generateStream, mulberry32 } from "$lib/engine/stream";
import type { Command } from "$lib/engine/types";

const file = JSON.parse(
  readFileSync(new URL("../../../data/synthetic-orders.json", import.meta.url), "utf8"),
) as { synthetic: boolean; label: string; ticker: string; generator: object; commands: Command[] };

describe("determinism", () => {
  test("replaying the same commands twice gives identical events, trades and book", () => {
    const a = replay(file.commands);
    const b = replay(JSON.parse(JSON.stringify(file.commands)));
    expect(b.events).toEqual(a.events);
    expect(b.engine.trades()).toEqual(a.engine.trades());
    expect(b.engine.snapshot()).toEqual(a.engine.snapshot());
  });

  test("the same seed gives the same stream; another seed a different one", () => {
    expect(generateStream({ seed: 42, count: 200 })).toEqual(generateStream({ seed: 42, count: 200 }));
    expect(generateStream({ seed: 43, count: 200 })).not.toEqual(generateStream({ seed: 42, count: 200 }));
  });

  test("a stream is a prefix of a longer one with the same seed", () => {
    expect(generateStream({ seed: 7, count: 300 }).slice(0, 120)).toEqual(
      generateStream({ seed: 7, count: 120 }),
    );
  });

  test("mulberry32 is reproducible and in [0, 1)", () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
  });
});

describe("data/synthetic-orders.json", () => {
  test("is the default stream, unchanged (re-run npm run stream after changing the generator)", () => {
    expect(file.generator).toEqual({ ...DEFAULT_STREAM });
    expect(file.commands).toEqual(generateStream(DEFAULT_STREAM));
  });

  test("is labelled synthetic, for the made-up ticker DEMO", () => {
    expect(file.synthetic).toBe(true);
    expect(file.ticker).toBe("DEMO");
    expect(file.label).toMatch(/SYNTHETIC/);
    expect(file.label).toMatch(/Not market data/);
    for (const c of file.commands) if (c.op === "new") expect(c.order.owner).toBe("synthetic");
  });

  test("has a realistic mix, and every command is accepted", () => {
    const ops = file.commands.reduce<Record<string, number>>((m, c) => {
      const k = c.op === "new" ? c.order.type : c.op;
      m[k] = (m[k] ?? 0) + 1;
      return m;
    }, {});
    expect(Object.keys(ops).sort()).toEqual(["cancel", "limit", "market", "replace"]);
    const { events, engine } = replay(file.commands);
    expect(events.filter((e) => e.type === "rejected")).toEqual([]);
    expect(engine.trades().length).toBeGreaterThan(100);
    // The book stays two-sided and near $100.
    const { bid, ask } = engine.bbo();
    expect(bid && ask).toBeTruthy();
    expect(Math.abs(bid!.price - 10000)).toBeLessThan(300);
  });
});
