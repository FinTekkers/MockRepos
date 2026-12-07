// parseTrade: the one validator for sample trades and POST bodies.
import { describe, expect, test } from "vitest";
import { loadSamples } from "../src/samples.js";
import { parseTrade, tradeJson } from "../src/trade.js";
import { TERM, samples } from "./helpers.js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const bad = (over: Record<string, unknown>) => () => parseTrade({ ...TERM, ...over });

describe("parseTrade", () => {
  test("the four samples load, each with its example", () => {
    expect(samples.map((s) => s.trade.id)).toEqual(["ust-10y-term-repo", "ust-2y-reverse-across-coupon", "ust-bill-open-repo", "ust-30y-reverse"]);
    expect(samples[2].trade.endDate).toBeUndefined();
    expect(samples[2].closeDate?.toISODate()).toBe("2026-12-04");
  });
  test("round-trips through tradeJson", () => {
    const j = tradeJson(parseTrade(TERM));
    expect(j).toMatchObject({ type: "term", direction: "repo", haircut: "0.02", repoRate: "0.0392", endDate: "2026-12-02" });
    expect(tradeJson(parseTrade(j)).collateral).toEqual(j.collateral);
  });
  test("bad fields name themselves", () => {
    expect(bad({ direction: "lend" })).toThrow(/direction must be one of repo, reverse/);
    expect(bad({ cleanPrice: "abc" })).toThrow(/cleanPrice is not a number/);
    expect(bad({ cleanPrice: -1 })).toThrow(/cleanPrice must be greater than 0/);
    expect(bad({ startDate: "18/11/2026" })).toThrow(/startDate must be a date/);
    expect(bad({ endDate: "2026-11-18" })).toThrow(/endDate must be after startDate/);
    expect(bad({ collateral: { ...TERM.collateral, cusip: "x" } })).toThrow(/cusip/);
    expect(bad({ collateral: { ...TERM.collateral, face: "0" } })).toThrow(/face must be greater than 0/);
    expect(bad({ collateral: "nope" })).toThrow(/collateral must be an object/);
  });
  test("exactly one of haircut / initialMargin", () => {
    expect(bad({ initialMargin: "1.02" })).toThrow(/exactly one/);
    expect(bad({ haircut: undefined })).toThrow(/exactly one/);
    expect(bad({ haircut: undefined, initialMargin: "0.98" })).toThrow(/initialMargin must be at least 1/);
  });
  test("term takes repoRate, open takes rateFixings", () => {
    expect(bad({ rateFixings: [{ date: "2026-11-18", rate: "0.04" }] })).toThrow(/term repo takes repoRate/);
    expect(bad({ endDate: undefined })).toThrow(/open repo \(no endDate\) takes rateFixings/);
    expect(bad({ endDate: undefined, repoRate: undefined })).toThrow(/rateFixings must be a non-empty list/);
    expect(bad({ endDate: undefined, repoRate: undefined, rateFixings: [{ date: "2026-11-19", rate: "0.04" }] })).toThrow(/first rate fixing/);
    expect(
      bad({ endDate: undefined, repoRate: undefined, rateFixings: [{ date: "2026-11-18", rate: "0.04" }, { date: "2026-11-18", rate: "0.05" }] })
    ).toThrow(/increasing order/);
  });
  test("a bill needs no coupon; the term may not outlive the collateral", () => {
    const bill = parseTrade({ ...TERM, collateral: { cusip: "912797WN3", kind: "bill", maturityDate: "2027-01-05", face: "1000000" } });
    expect(bill.collateral.coupon.isZero()).toBe(true);
    expect(bad({ endDate: "2036-03-01" })).toThrow(/on or before collateral.maturityDate/);
  });
  test("a bad data file names the entry", () => {
    const f = join(tmpdir(), `repo-trades-${process.pid}.json`);
    const example = { mtm: { valuationDate: "2026-11-25", valuationPrice: "95" } };
    writeFileSync(f, JSON.stringify({ trades: [{ ...TERM, id: "a", example }, { ...TERM, id: "a", example }] }));
    expect(() => loadSamples(f)).toThrow(/trades\[1\]: duplicate trade id a/);
    writeFileSync(f, JSON.stringify({ trades: [{ ...TERM, example }] }));
    expect(() => loadSamples(f)).toThrow(/trades\[0\]: id is required/);
  });
});
