// The server load: closes decoded from the recorded PriceProtos, checked
// against the readable copy in each line; a disagreement is reported, not used.
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { DEFAULT_DATA_DIR, loadFund, readCloses } from "$lib/server/fund";
import { load } from "../routes/+page.server";

const scratch = mkdtempSync(join(tmpdir(), "fund-nav-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("loadFund", () => {
  test("loads the fund, nine synthetic orders and four recorded series", () => {
    const d = loadFund(DEFAULT_DATA_DIR);
    expect(d.errors).toEqual([]);
    expect(d.orders).toHaveLength(9);
    expect(Object.fromEntries(Object.entries(d.closes).map(([k, v]) => [k, v.length]))).toEqual({ SPY: 61, XLK: 61, "91282CJN2": 59, "91282CPJ4": 59 });
    expect(d.fund.name).toMatch(/synthetic/);
  });
  test("closes come from the PriceProto: first SPY close 759.893066 on 1 Sep 2026", () => {
    const spy = readCloses(join(DEFAULT_DATA_DIR, "prices", "SPY.jsonl"));
    expect(spy[0]).toEqual({ date: "2026-09-01", price: "759.893066" });
    expect(spy.at(-1)).toEqual({ date: "2026-11-25", price: "716.700012" });
  });
  test("a readable price that disagrees with its proto is an error, not data", () => {
    const dir = join(scratch, "data");
    cpSync(DEFAULT_DATA_DIR, dir, { recursive: true });
    const f = join(dir, "prices", "XLK.jsonl");
    const lines = readFileSync(f, "utf8").split("\n");
    const row = JSON.parse(lines[0]);
    lines[0] = JSON.stringify({ ...row, price: "1.00" });
    writeFileSync(f, lines.join("\n"));
    const d = loadFund(dir);
    expect(d.errors).toHaveLength(1);
    expect(d.errors[0]).toMatch(/^XLK: .*disagrees/);
    expect(d.closes.XLK).toBeUndefined();
  });
  test("the page's server load returns the same data", () => {
    const d = load();
    expect(d.errors).toEqual([]);
    expect(d.fund.holdings.map((h) => h.id)).toEqual(["SPY", "XLK", "91282CJN2", "91282CPJ4"]);
  });
});
