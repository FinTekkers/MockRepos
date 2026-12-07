// The starter logic ($lib/perf/performance.ts). First on a four-day toy
// portfolio worked by hand, then on the recorded closes and the synthetic
// portfolio, where the figures match an independent Python computation
// (sub-period TWR between flows, bisection XIRR on the annual rate).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  dailyReturns,
  dailyValues,
  growth,
  mwrFlows,
  periodBase,
  periodStart,
  periodTable,
  summary,
  twr,
  xirr,
} from "$lib/perf/performance";
import { parsePortfolio } from "$lib/perf/portfolio";
import { niceTicks, pct } from "$lib/perf/format";
import type { Close, Portfolio } from "$lib/perf/types";

const cl = (pairs: [string, number][]): Close[] => pairs.map(([date, close]) => ({ date, close }));

// Day 1: deposit 1,000, buy 10 X at 100. Day 2: X 110 (+10%). Day 3: X 99
// (-10%), deposit 990 and buy 10 more. Day 4: X 108.90 (+10%).
const toy: Portfolio = {
  name: "toy", currency: "USD", inception: "2025-01-02", benchmark: "B", tickers: ["X"],
  flows: [{ date: "2025-01-02", amount: 1000 }, { date: "2025-01-06", amount: 990 }],
  trades: [{ date: "2025-01-02", ticker: "X", quantity: 10 }, { date: "2025-01-06", ticker: "X", quantity: 10 }],
};
const toyCloses = {
  X: cl([["2025-01-02", 100], ["2025-01-03", 110], ["2025-01-06", 99], ["2025-01-07", 108.9]]),
  B: cl([["2024-12-31", 49], ["2025-01-02", 50], ["2025-01-03", 51], ["2025-01-06", 52], ["2025-01-07", 55]]),
};

describe("toy portfolio, by hand", () => {
  const v = dailyValues(toy, toyCloses);
  test("daily market value starts at inception on the benchmark's calendar", () => {
    expect(v.map((d) => [d.date, d.marketValue, d.cash, d.flow])).toEqual([
      ["2025-01-02", 1000, 0, 1000],
      ["2025-01-03", 1100, 0, 0],
      ["2025-01-06", 1980, 0, 990],
      ["2025-01-07", 2178, 0, 0],
    ]);
  });
  test("daily returns strip the flow out of the day it lands", () => {
    const r = dailyReturns(v);
    expect(r[1]).toBeCloseTo(0.1, 12);
    expect(r[2]).toBeCloseTo(-0.1, 12); // (1,980 - 990) / 1,100 - 1
    expect(r[3]).toBeCloseTo(0.1, 12);
  });
  test("TWR links them: 1.1 x 0.9 x 1.1 - 1 = 8.9%", () => {
    expect(twr(v, 0, 3)).toBeCloseTo(0.089, 12);
    expect(twr(v, 2, 3)).toBeCloseTo(0.1, 12);
  });
  test("MWR flows: start value in, deposits in, end value out", () => {
    expect(mwrFlows(v, 0, 3)).toEqual([
      { date: "2025-01-02", amount: -1000 },
      { date: "2025-01-06", amount: -990 },
      { date: "2025-01-07", amount: 2178 },
    ]);
  });
  test("growth of 10,000 and the benchmark's", () => {
    const g = growth(v, toyCloses.B);
    expect(g[3].portfolio).toBeCloseTo(10890, 8);
    expect(g[3].benchmark).toBeCloseTo(11000, 8); // 55 / 50
  });
  test("summary: net contributions and gain", () => {
    expect(summary(v, toy.flows)).toEqual({ date: "2025-01-07", marketValue: 2178, cash: 0, netContributions: 1990, gain: 188 });
  });
});

describe("xirr", () => {
  test("one year at 10%", () => {
    const r = xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }]);
    expect(r.annualized).toBeCloseTo(0.1, 10);
    expect(r.period).toBeCloseTo(0.1, 10);
  });
  test("ACT/365: a leap year of 366 days annualizes a little lower", () => {
    const r = xirr([{ date: "2024-01-01", amount: -1000 }, { date: "2025-01-01", amount: 1100 }]);
    expect(r.annualized).toBeCloseTo(1.1 ** (365 / 366) - 1, 10);
    expect(r.days).toBe(366);
  });
  test("with a mid-period deposit the NPV is zero at the answer", () => {
    const flows = [{ date: "2025-01-02", amount: -1000 }, { date: "2025-07-01", amount: -500 }, { date: "2025-12-31", amount: 1650 }];
    const r = xirr(flows).annualized;
    const npv = flows.reduce((s, f) => s + f.amount / (1 + r) ** ((Date.parse(f.date) - Date.parse(flows[0].date)) / 86400000 / 365), 0);
    expect(Math.abs(npv)).toBeLessThan(1e-6);
  });
  test("no sign change gives NaN", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1 }, { date: "2025-02-01", amount: -1 }]).annualized).toBeNaN();
  });
});

describe("periods", () => {
  test("period starts", () => {
    expect(periodStart("MTD", "2026-12-04")).toBe("2026-12-01");
    expect(periodStart("QTD", "2026-08-15")).toBe("2026-07-01");
    expect(periodStart("YTD", "2026-08-15")).toBe("2026-01-01");
  });
});

describe("dailyValues errors", () => {
  test("a trade on a non-trading day, overselling, negative cash", () => {
    const bad = (patch: Partial<Portfolio>) => () => dailyValues({ ...toy, ...patch }, toyCloses);
    expect(bad({ trades: [{ date: "2025-01-04", ticker: "X", quantity: 1 }] })).toThrow(/not a trading day/);
    expect(bad({ trades: [...toy.trades, { date: "2025-01-07", ticker: "X", quantity: -21 }] })).toThrow(/sells more X/);
    expect(bad({ trades: [{ date: "2025-01-02", ticker: "X", quantity: 11 }] })).toThrow(/cash goes negative/);
    expect(bad({ inception: "2025-01-04" })).toThrow(/not a trading day/);
  });
});

// ---- The recorded closes and the synthetic portfolio --------------------

const DATA = new URL("../../../data/", import.meta.url);
const portfolio = parsePortfolio(JSON.parse(readFileSync(new URL("portfolio.json", DATA), "utf8")));
const closes: Record<string, Close[]> = Object.fromEntries(
  [...portfolio.tickers, portfolio.benchmark].map((t) => [
    t,
    readFileSync(new URL(`prices/${t}.jsonl`, DATA), "utf8").trim().split("\n").map((l) => {
      const j = JSON.parse(l);
      return { date: j.asOf.slice(0, 10), close: Number(j.price) };
    }),
  ])
);
const values = dailyValues(portfolio, closes);

describe("the synthetic portfolio on recorded closes", () => {
  test("is labelled synthetic and validates", () => {
    expect(JSON.parse(readFileSync(new URL("portfolio.json", DATA), "utf8"))._note).toMatch(/SYNTHETIC/);
    expect(portfolio.tickers).toEqual(["AAPL", "MSFT", "NVDA", "XLK"]);
    expect(() => parsePortfolio({ ...portfolio, flows: [{ date: "2025-10-14", amount: 5 }] })).toThrow(/first flow must be a deposit on the inception/);
    expect(() => parsePortfolio({ ...portfolio, trades: [{ date: "2025-10-13", ticker: "aapl", quantity: 1 }] })).toThrow(/ticker/);
  });
  test("289 days; cash after each flow-day's trades", () => {
    expect(values).toHaveLength(289);
    const cash = (d: string) => values.find((v) => v.date === d)!.cash.toFixed(2);
    expect(["2025-10-13", "2026-01-15", "2026-04-01", "2026-07-01", "2026-10-01"].map(cash)).toEqual([
      "2673.93", "3849.54", "1725.31", "2289.10", "2677.80",
    ]);
    expect(values[0].marketValue).toBeCloseTo(100000, 6);
  });
  test("end value and gain on 4 Dec 2026", () => {
    const s = summary(values, portfolio.flows);
    expect(s.marketValue.toFixed(2)).toBe("129667.65");
    expect(s.netContributions).toBe(120000);
    expect(s.gain.toFixed(2)).toBe("9667.65");
  });
  test("period table to 4 Dec 2026 (matches the Python check to 6 places)", () => {
    const rows = periodTable(values, closes.SPY);
    const fmt = (x: number) => x.toFixed(6);
    expect(rows.map((r) => [r.period, r.from, fmt(r.twr), fmt(r.benchmark), fmt(r.mwr)])).toEqual([
      ["MTD", "2026-11-30", "-0.031337", "-0.006604", "-0.031337"],
      ["QTD", "2026-09-30", "-0.134876", "-0.045304", "-0.134529"],
      ["YTD", "2025-12-31", "0.079260", "0.076031", "0.070521"],
      ["SI", "2025-10-13", "0.091258", "0.109941", "0.083154"],
    ]);
    const si = rows[3];
    expect(si.days).toBe(417);
    expect(fmt(si.annualized!.mwr)).toBe("0.072419");
    expect(si.annualized!.twr).toBeCloseTo(1.091258 ** (365 / 417) - 1, 5);
    expect(rows[0].annualized).toBeUndefined();
    expect(si.excess).toBeCloseTo(si.twr - si.benchmark, 12);
  });
  test("with no flows in a period, MWR equals TWR (MTD)", () => {
    const [mtd] = periodTable(values, closes.SPY);
    expect(mtd.mwr).toBeCloseTo(mtd.twr, 9);
  });
  test("an as-of inside the first quarter runs QTD and YTD from inception", () => {
    const to = values.findIndex((v) => v.date === "2025-11-28");
    expect(periodBase(values, "QTD", to)).toEqual({ from: 0, fromInception: true });
    expect(periodBase(values, "MTD", to)).toEqual({ from: values.findIndex((v) => v.date === "2025-10-31"), fromInception: false });
    const rows = periodTable(values, closes.SPY, to);
    expect(rows[1].twr).toBeCloseTo(rows[3].twr, 12);
  });
  test("SI TWR equals the growth chart's last point", () => {
    const g = growth(values, closes.SPY);
    expect(g.at(-1)!.portfolio / 10000 - 1).toBeCloseTo(periodTable(values, closes.SPY)[3].twr, 10);
  });
});

describe("format", () => {
  test("pct and niceTicks", () => {
    expect(pct(0.091258)).toBe("+9.13%");
    expect(pct(-0.031337)).toBe("−3.13%");
    expect(pct(NaN)).toBe("—");
    expect(niceTicks(9000, 12400, 5)).toEqual([9000, 10000, 11000, 12000]);
  });
});
