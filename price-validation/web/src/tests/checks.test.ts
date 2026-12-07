// The checks on small hand-made series, each worked by hand in the comment
// next to it. No data/ and no network: these are the rules alone.
import { describe, expect, test } from "vitest";
import { addDays, expectedDays, isExpected, weekday } from "$lib/pv/calendars";
import {
  DEFAULT_THRESHOLDS,
  checkBidAsk,
  checkDuplicate,
  checkMissing,
  checkNonPositive,
  checkSourceOutage,
  checkSpike,
  checkStale,
  countBySeverity,
  logReturns,
  runChecks,
  sortExceptions,
  stdev,
  thresholdProblems,
} from "$lib/pv/checks";
import { applyScenario, markScenario, scenarios } from "$lib/pv/scenarios";
import type { Holidays, Observation, Series, SyntheticFeed, Thresholds } from "$lib/pv/types";

const T: Thresholds = { ...DEFAULT_THRESHOLDS, asOf: "2026-12-31" };
const HOL: Holidays = { SIFMA: ["2026-11-11", "2026-11-26"], NYSE: ["2026-11-26"] };
const ob = (date: string, price: number | null, bid: number | null = null, ask: number | null = null): Observation => ({
  date,
  price,
  bid,
  ask,
});
const series = (id: string, observations: Observation[], extra: Partial<Series> = {}): Series => ({
  id,
  label: id,
  source: "Src",
  calendar: "weekdays",
  observations,
  ...extra,
});
/** Weekday dates from `from`, `n` of them. */
function weekdays(from: string, n: number): string[] {
  return expectedDays(from, addDays(from, n * 2), "weekdays", {}).slice(0, n);
}

describe("calendars", () => {
  test("2 Dec 2026 is a Wednesday; weekends are closed except on daily", () => {
    expect(weekday("2026-12-02")).toBe(3);
    expect(isExpected("2026-12-05", "weekdays", HOL)).toBe(false);
    expect(isExpected("2026-12-05", "daily", HOL)).toBe(true);
  });

  test("Veterans Day: SIFMA (FedInvest) closed, NYSE open", () => {
    expect(isExpected("2026-11-11", "SIFMA", HOL)).toBe(false);
    expect(isExpected("2026-11-11", "NYSE", HOL)).toBe(true);
    expect(isExpected("2026-11-11", "weekdays", HOL)).toBe(true);
  });

  test("Thanksgiving week: 23–27 Nov has 4 SIFMA days, 7 daily days in 23–29 Nov", () => {
    expect(expectedDays("2026-11-23", "2026-11-29", "SIFMA", HOL)).toEqual([
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-27",
    ]);
    expect(expectedDays("2026-11-23", "2026-11-29", "daily", HOL)).toHaveLength(7);
  });

  test("addDays crosses month ends in UTC", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("stale", () => {
  // Mon–Fri 100, 101, 101, 101, 101: the price is unchanged for 3 days
  // (Wed, Thu, Fri repeat Tue's) → one medium exception, Tue to Fri.
  const d = weekdays("2026-11-02", 6);
  test("three repeats flag at staleDays = 3, two do not", () => {
    const s = series("A", [ob(d[0], 100), ob(d[1], 101), ob(d[2], 101), ob(d[3], 101), ob(d[4], 101)]);
    const [x] = checkStale(s, T);
    expect(x).toMatchObject({ rule: "stale", severity: "medium", from: d[1], date: d[4], value: 101 });
    expect(x.message).toMatch(/unchanged for 3 days/);
    expect(checkStale(series("B", s.observations.slice(0, 4)), T)).toEqual([]);
  });

  test("six repeats (2 × staleDays) is high; a day with no price does not break the run", () => {
    const obs = weekdays("2026-11-02", 8).map((dt, i) => ob(dt, i === 3 ? null : 50));
    expect(checkStale(series("C", obs), T)).toMatchObject([{ severity: "high", from: obs[0].date, date: obs[7].date }]);
  });

  test("zeros are left to the zero rule", () => {
    expect(checkStale(series("D", d.map((dt) => ob(dt, 0))), T)).toEqual([]);
  });
});

describe("missing", () => {
  test("a gap of one weekday is high; weekends and holidays are not expected", () => {
    // Thu 5, (Fri 6 missing), Mon 9, Tue 10, (Wed 11 Veterans Day, SIFMA closed), Thu 12.
    const s = series("T", [ob("2026-11-05", 1), ob("2026-11-09", 1), ob("2026-11-10", 1), ob("2026-11-12", 1)], {
      calendar: "SIFMA",
    });
    const xs = checkMissing(s, { ...T, asOf: "2026-11-12" }, HOL);
    expect(xs).toHaveLength(1);
    expect(xs[0]).toMatchObject({ rule: "missing", severity: "high", date: "2026-11-06" });
    expect(xs[0].from).toBeUndefined();
  });

  test("a run of 3+ days to as-of is one critical exception (the feed stopped)", () => {
    // Fri 2 Oct is the last row; as of Fri 9 Oct: Mon 5 – Fri 9 = 5 days.
    const s = series("FX", [ob("2026-10-01", 1.1), ob("2026-10-02", 1.1)]);
    const [x] = checkMissing(s, { ...T, asOf: "2026-10-09" }, HOL);
    expect(x).toMatchObject({ severity: "critical", from: "2026-10-05", date: "2026-10-09" });
    expect(x.message).toMatch(/^5 business days: no price stored/);
  });

  test("a row with bid/ask but no price is medium, and separate from a missing row", () => {
    // Mon 30 Nov priced, Tue 1 Dec quotes only, Wed 2 Dec no row, Thu 3 Dec priced.
    const s = series("Q", [ob("2026-11-30", 99), ob("2026-12-01", null, 98.9, 99.1), ob("2026-12-03", 99)]);
    const xs = checkMissing(s, { ...T, asOf: "2026-12-03" }, HOL);
    expect(xs.map((x) => [x.date, x.severity])).toEqual([
      ["2026-12-01", "medium"],
      ["2026-12-02", "high"],
    ]);
    expect(xs[0].message).toMatch(/bid\/ask stored but no price/);
  });

  test("nothing before the first row and nothing after as-of is expected", () => {
    const s = series("L", [ob("2026-12-01", 1), ob("2026-12-02", 1), ob("2026-12-10", 1)]);
    expect(checkMissing(s, { ...T, asOf: "2026-12-02" }, HOL)).toEqual([]);
  });
});

describe("zero / negative", () => {
  test("any of price, bid or ask at or below zero is critical", () => {
    const s = series("Z", [ob("2026-12-01", 0, 99.5, 99.6), ob("2026-12-02", 99, -1, 99.6), ob("2026-12-03", 99, 98, 100)]);
    const xs = checkNonPositive(s, T);
    expect(xs.map((x) => [x.date, x.severity, x.message])).toEqual([
      ["2026-12-01", "critical", "price 0"],
      ["2026-12-02", "critical", "bid -1"],
    ]);
  });
});

describe("spike", () => {
  test("stdev is the sample (n − 1) standard deviation", () => {
    // 2, 4, 4, 4, 5, 5, 7, 9: mean 5, Σ(x − 5)² = 32, 32 / 7 = 4.5714…
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 12);
    expect(stdev([1])).toBeNaN();
  });

  test("log returns skip days without a positive price", () => {
    const s = series("R", [ob("2026-12-01", 100), ob("2026-12-02", null), ob("2026-12-03", 0), ob("2026-12-04", 110)]);
    const [r] = logReturns(s, T.asOf);
    expect(r.date).toBe("2026-12-04");
    expect(r.r).toBeCloseTo(Math.log(1.1), 12);
  });

  // Returns alternate +1% / −1% (σ ≈ 1.026% over any 20), then one +10%:
  // 10 / 1.026 ≈ 9.75σ > 5 → medium (not above 2k = 10 → not high).
  function zigzag(last: number): Series {
    const dates = weekdays("2026-06-01", 23);
    let p = 100;
    const obs = [ob(dates[0], p)];
    for (let i = 1; i < 22; i++) obs.push(ob(dates[i], (p *= Math.exp(i % 2 ? 0.01 : -0.01))));
    obs.push(ob(dates[22], p * Math.exp(last)));
    return series("S", obs);
  }

  test("a +10% day after ±1% days is flagged at k = 5; σ uses only the days before it", () => {
    const xs = checkSpike(zigzag(0.1), T);
    expect(xs).toHaveLength(1);
    const sigma = stdev(Array.from({ length: 20 }, (_, i) => (i % 2 ? -0.01 : 0.01)));
    expect(xs[0].severity).toBe("medium");
    expect(xs[0].message).toContain(`${(0.1 / sigma).toFixed(1)}σ`);
  });

  test("above 2k σ is high; a normal day is not flagged; fewer than window returns: nothing", () => {
    expect(checkSpike(zigzag(0.25), T)[0].severity).toBe("high");
    expect(checkSpike(zigzag(0.01), T)).toEqual([]);
    expect(checkSpike(zigzag(0.1), { ...T, spikeWindow: 30 })).toEqual([]);
  });
});

describe("bid / ask", () => {
  test("bid above ask is high (inverted), equal is low (locked), normal and one-sided rows pass", () => {
    const s = series("B", [
      ob("2026-12-01", 100, 100.1, 100.0),
      ob("2026-12-02", 100, 100, 100),
      ob("2026-12-03", 100, 99.9, 100.1),
      ob("2026-12-04", 100, 99.9, null),
    ]);
    expect(checkBidAsk(s, T).map((x) => [x.date, x.severity, x.message])).toEqual([
      ["2026-12-01", "high", "inverted: bid 100.1 > ask 100"],
      ["2026-12-02", "low", "locked: bid 100 = ask 100"],
    ]);
  });
});

describe("duplicate", () => {
  test("two identical rows for a day are low; differing rows are high", () => {
    const s = series("D", [ob("2026-12-01", 1), ob("2026-12-01", 1), ob("2026-12-02", 1), ob("2026-12-02", 2)]);
    expect(checkDuplicate(s, T).map((x) => [x.date, x.severity])).toEqual([
      ["2026-12-01", "low"],
      ["2026-12-02", "high"],
    ]);
  });
});

describe("source outage", () => {
  // Three series of one source, Mon 30 Nov – Wed 2 Dec. Tue: 2 of 3 bad
  // (one missing, one zero) → 0.67 > 0.5 → critical. Wed: 1 of 3 → no.
  const a = series("A", [ob("2026-11-30", 1), ob("2026-12-01", 1), ob("2026-12-02", 1)]);
  const b = series("B", [ob("2026-11-30", 1), ob("2026-12-02", null, 1, 1)]);
  const c = series("C", [ob("2026-11-30", 1), ob("2026-12-01", 0), ob("2026-12-02", 1)]);
  const t = { ...T, asOf: "2026-12-02" };

  test("more than half of a source bad on one day is one critical exception", () => {
    const xs = checkSourceOutage([a, b, c], t, HOL);
    expect(xs).toHaveLength(1);
    expect(xs[0]).toMatchObject({ rule: "sourceOutage", severity: "critical", seriesId: "Src", date: "2026-12-01" });
    expect(xs[0].message).toBe("Src: 2 of 3 series missing, without a price, or zero (B, C)");
  });

  test("exactly the share passes; a lower share flags Wednesday too; one series is never an outage", () => {
    expect(checkSourceOutage([a, b], t, HOL)).toEqual([]); // Tue and Wed: 1 of 2 = 0.5
    expect(checkSourceOutage([a, b, c], { ...t, outageShare: 0.3 }, HOL).map((x) => x.date)).toEqual([
      "2026-12-01",
      "2026-12-02",
    ]);
    expect(checkSourceOutage([b], t, HOL)).toEqual([]);
  });

  test("other sources are counted separately", () => {
    const other = series("X", [ob("2026-11-30", 1), ob("2026-12-01", 1)], { source: "Other" });
    expect(checkSourceOutage([a, b, c, other], t, HOL).map((x) => x.seriesId)).toEqual(["Src"]);
  });
});

describe("runChecks", () => {
  test("sorted by severity, then newest first; failed series skipped; counts", () => {
    const s = series("A", [ob("2026-12-01", 1, 2, 1), ob("2026-12-02", 0), ob("2026-12-04", 1)]);
    const bad = series("E", [], { error: "down" });
    const xs = runChecks([s, bad], { ...T, asOf: "2026-12-04" }, HOL);
    expect(xs.map((x) => [x.severity, x.rule, x.date])).toEqual([
      ["critical", "nonPositive", "2026-12-02"],
      ["high", "missing", "2026-12-03"],
      ["high", "bidAsk", "2026-12-01"],
    ]);
    expect(countBySeverity(xs)).toEqual({ critical: 1, high: 2, medium: 0, low: 0 });
    expect(sortExceptions([...xs].reverse())).toEqual(xs);
  });

  test("threshold validation", () => {
    expect(thresholdProblems({ ...T })).toEqual([]);
    expect(thresholdProblems({ ...T, staleDays: 0, spikeK: 0, spikeWindow: 1.5, outageShare: 1, asOf: "" })).toHaveLength(5);
  });
});

describe("synthetic scenarios", () => {
  const feed: SyntheticFeed = {
    synthetic: true,
    label: "SYNTHETIC",
    note: "",
    source: "Src",
    date: "2026-12-01",
    rows: [{ cusip: "A", buy: 100.2, sell: 100.1, endOfDay: 0 }],
  };
  const a = series("A", [ob("2026-11-30", 100), ob("2026-12-01", 100.15), ob("2026-12-02", 100.2)]);
  const other = series("X", [ob("2026-12-01", 5)], { source: "Other" });

  test("published: the day's row becomes price 0, bid = SELL, ask = BUY, marked synthetic", () => {
    const [s, o] = applyScenario([a, other], feed, "published");
    expect(s.observations[1]).toEqual({ date: "2026-12-01", price: 0, bid: 100.1, ask: 100.2, synthetic: true });
    expect(s.observations).toHaveLength(3);
    expect(o).toBe(other);
    expect(a.observations[1].price).toBe(100.15); // input untouched
  });

  test("stored: the day's rows are gone for the whole source; recorded is unchanged", () => {
    const [s] = applyScenario([a, other], feed, "stored");
    expect(s.observations.map((x) => x.date)).toEqual(["2026-11-30", "2026-12-02"]);
    expect(applyScenario([a], feed, "recorded")[0]).toBe(a);
    expect(scenarios(feed).map((x) => [x.id, x.synthetic])).toEqual([
      ["recorded", false],
      ["published", true],
      ["stored", true],
    ]);
  });

  test("markScenario flags the feed day's exceptions for its source (stored rows leave nothing to mark)", () => {
    const stored = applyScenario([a, other], feed, "stored");
    const xs = runChecks(stored, { ...T, asOf: "2026-12-02" }, HOL);
    // A misses the feed day (marked); X misses 2 Dec, another source (not marked).
    expect(xs.map((x) => [x.seriesId, x.date, x.synthetic])).toEqual([
      ["X", "2026-12-02", undefined],
      ["A", "2026-12-01", undefined],
    ]);
    expect(markScenario(xs, stored, feed, "stored").map((x) => x.synthetic)).toEqual([undefined, true]);
    expect(markScenario(xs, stored, feed, "recorded")).toBe(xs);
  });
});
