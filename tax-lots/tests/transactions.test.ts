import { describe, expect, test } from "vitest";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { METHODS, replay } from "../src/lots.js";
import { allocate } from "../src/money.js";
import { loadBook, parseTransaction } from "../src/transactions.js";
import { book, d } from "./helpers.js";

describe("data/transactions.json", () => {
  test("is labelled synthetic", () => {
    const raw = JSON.parse(readFileSync(new URL("../data/transactions.json", import.meta.url), "utf8"));
    expect(raw._note).toMatch(/SYNTHETIC/);
    expect(raw.marks._note).toMatch(/Synthetic/);
  });
  test("loads and replays under every method", () => {
    expect(book.transactions).toHaveLength(15);
    expect(Object.keys(book.marks.prices)).toEqual(["AAPL", "MSFT", "NVDA"]);
    for (const m of METHODS) expect(() => replay(book.transactions, m)).not.toThrow();
  });
  test("duplicate ids and bad rows name the entry", () => {
    const dir = mkdtempSync(join(tmpdir(), "tax-lots-"));
    const write = (doc: unknown) => {
      const f = join(dir, "t.json");
      writeFileSync(f, JSON.stringify(doc));
      return f;
    };
    const marks = { date: "2026-01-02", prices: {} };
    const row = { id: "a", date: "2025-01-02", ticker: "AAPL", side: "BUY", quantity: "1", price: "1" };
    expect(() => loadBook(write({ marks, transactions: [row, row] }))).toThrow(/duplicate transaction id a/);
    expect(() => loadBook(write({ marks, transactions: [{ ...row, price: "-1" }] }))).toThrow(/transactions\[0\]: price must be greater than 0/);
    expect(() => loadBook(write({ marks }))).toThrow(/expected/);
  });
});

describe("parseTransaction", () => {
  const ok = { id: "x", date: "2025-01-02", ticker: "AAPL", side: "SELL", quantity: "1.5", price: "10" };
  test("fractional shares and default fees", () => {
    const t = parseTransaction(ok);
    expect([t.quantity.toString(), t.fees.toString()]).toEqual(["1.5", "0"]);
  });
  test.each([
    [{ side: "DEPOSIT" }, /side must be BUY or SELL/],
    [{ ticker: "aapl" }, /ticker/],
    [{ quantity: "0" }, /quantity must be greater than 0/],
    [{ fees: "-1" }, /fees must be 0 or more/],
    [{ side: "BUY", lots: [{ lot: "a", quantity: "1" }] }, /lots is only for a SELL/],
    [{ lots: [] }, /non-empty list/],
  ])("rejects %j", (patch, err) => {
    expect(() => parseTransaction({ ...ok, ...patch })).toThrow(err);
  });
});

describe("allocate", () => {
  test("parts are whole cents and add up to the total", () => {
    const parts = allocate(d("100.00"), [d(1), d(1), d(1)]);
    expect(parts.map((p) => p.toFixed(2))).toEqual(["33.33", "33.33", "33.34"]);
  });
});
