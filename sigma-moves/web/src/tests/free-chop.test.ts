/**
 * US-367 metrics 1 and 2: the chop panel's maths ($lib/free/chop), on a
 * hand-built series and on SPY's stored closes recorded 29 Nov 2026
 * (fixtures/chop-spy-adjusted-2026-11-28.json, dividend-adjusted daily
 * closes through 2026-11-27). Plus the per-request read memo the route uses
 * and chopSpec's shading staying inside the range drawn.
 */
import chopFixture from "./fixtures/chop-spy-adjusted-2026-11-28.json";
import { describe, expect, test, vi } from "vitest";
import {
  CHOP_BEAR,
  CHOP_MOVE,
  CHOP_STREAK,
  CHOP_THRESHOLD,
  DEFAULT_CHOP_RANGE,
  bearSpans,
  chopCounts,
  chopRangeParam,
  chopWeeks,
  currentStreak,
  isBigMove,
  moveLabel,
  parseChopRange,
  weeklyReturns,
  weeksInRange,
  type ChopWeek,
  type WeeklyReturn,
} from "$lib/free/chop";
import { chopSpec } from "$lib/free/charts";
import type { Close } from "$lib/free/sigma";
import { memoCloses } from "$lib/server/free-chop";

/** The ISO date `n` days after `from`. */
function plus(from: string, n: number): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The n-th Friday from 2024-01-05 (a Friday). */
const fri = (n: number) => plus("2024-01-05", 7 * n);

/** Friday closes from 100 with these weekly returns: week i is fri(i + 1). */
function fridayCloses(rets: number[]): Close[] {
  const out: Close[] = [{ date: fri(0), close: 100 }];
  rets.forEach((r, i) =>
    out.push({ date: fri(i + 1), close: out[i].close * (1 + r) })
  );
  return out;
}

const weeks = (rets: number[]): WeeklyReturn[] =>
  rets.map((ret, i) => ({ date: fri(i + 1), ret }));

describe("metric 1: weekly returns, counts and streak on a hand-built series", () => {
  test("a week closes on its last trading day and is labelled with its Friday, holiday or not", () => {
    const closes: Close[] = [
      { date: "2024-03-25", close: 90 }, // Mon
      { date: "2024-03-28", close: 100 }, // Thu: Good Friday 03-29 shut
      { date: "2024-04-01", close: 101 },
      { date: "2024-04-05", close: 110 }, // Fri
      { date: "2024-04-05", close: 105 }, // a repeated date keeps its last
      { date: "2024-04-08", close: Number.NaN }, // dropped
      { date: "2024-04-10", close: 84 }, // Wed is that week's last
    ];
    expect(weeklyReturns(closes)).toEqual([
      { date: "2024-04-05", ret: 105 / 100 - 1 },
      { date: "2024-04-12", ret: 84 / 105 - 1 },
    ]);
    expect(weeklyReturns(closes)[0].date).toBe("2024-04-05");
    // The first stored week (labelled 2024-03-29) has no return.
  });

  test("13-week counts are exact; weeks 1–12 give no bar; a week-1 move leaves at week 14", () => {
    const rets = [0.03, ...Array(12).fill(0.01), 0.01, -0.04, 0.001];
    const counts = chopCounts(weeklyReturns(fridayCloses(rets)));
    // 16 weekly returns: bars on weeks 13–16 only.
    expect(counts.map((c) => [c.date, c.count])).toEqual([
      [fri(13), 1], // weeks 1–13: week 1's +3%
      [fri(14), 0], // weeks 2–14: week 1 has left
      [fri(15), 1], // weeks 3–15: week 15's −4%
      [fri(16), 1],
    ]);
    expect(chopCounts(weeks(Array(12).fill(0.05)))).toEqual([]);
  });

  test("±2.5% built from closes counts (40 → 41 is 0.0249… in floats); 2.4999% does not", () => {
    const up = 41 / 40 - 1;
    expect(up).toBeLessThan(CHOP_THRESHOLD); // float error the check absorbs
    expect(isBigMove(up)).toBe(true);
    expect(isBigMove(97.5 / 100 - 1)).toBe(true);
    expect(isBigMove(102.499 / 100 - 1)).toBe(false);
    expect(isBigMove(97.501 / 100 - 1)).toBe(false);

    const closes: Close[] = [
      { date: fri(0), close: 40 },
      { date: fri(1), close: 41 }, // +2.5%
      { date: fri(2), close: 41 * 0.975 }, // −2.5%
      { date: fri(3), close: 41 * 0.975 * 1.024999 }, // +2.4999%
    ];
    const counts = chopCounts(weeklyReturns(closes), 3);
    expect(counts).toHaveLength(1);
    expect(counts[0].count).toBe(2);
  });

  test("the current streak is exact, and empty when the latest week is not a move", () => {
    const tail = [0.03, 0.001, -0.026, 0.025, -0.05];
    expect(currentStreak(weeks(tail))).toEqual(weeks(tail).slice(2));
    expect(currentStreak(weeks([...tail, 0.024]))).toEqual([]);
    expect(currentStreak([])).toEqual([]);

    // chopWeeks flags only that latest run, not the earlier big week.
    const rets = [0.03, ...Array(12).fill(0.001), 0.03, 0.001, ...tail];
    const flags = chopWeeks(fridayCloses(rets)).map(([d, , f]) => [d, f]);
    const streak = flags.filter(([, f]) => (f as number) & CHOP_STREAK);
    expect(streak.map(([d]) => d)).toEqual([fri(18), fri(19), fri(20)]);
    expect(flags.find(([d]) => d === fri(14))?.[1]).toBe(CHOP_MOVE);
  });
});

describe("metric 1: bear spans on daily closes", () => {
  const daily = (xs: number[]): Close[] =>
    xs.map((close, i) => ({ date: plus("2024-01-01", i), close }));

  test("a span starts at the latest high, opens at exactly 20%, and ends on a close equal to the high", () => {
    // A = 100, a 10% dip, a higher high B = 110, then 88: exactly 20% off B.
    const closes = daily([100, 90, 110, 95, 88, 92, 109.99, 110, 111]);
    expect(bearSpans(closes)).toEqual([
      { start: "2024-01-03", end: "2024-01-08" },
    ]);
  });

  test("19.99% does not open a span; exactly 20% does", () => {
    expect(bearSpans(daily([100, 80.01, 100.5]))).toEqual([]);
    expect(bearSpans(daily([100, 80]))).toEqual([
      { start: "2024-01-01", end: null },
    ]);
  });

  test("a span not yet regained is open (end null), after an earlier closed one", () => {
    const closes = daily([100, 75, 100, 120, 96, 90, 119.99]);
    expect(bearSpans(closes)).toEqual([
      { start: "2024-01-01", end: "2024-01-03" },
      { start: "2024-01-04", end: null },
    ]);
  });

  test("a week is shaded when its Friday is inside a span", () => {
    const rets = Array(14).fill(0.001);
    rets[13] = -0.25; // the last week falls 25%
    const last = chopWeeks(fridayCloses(rets)).at(-1) as ChopWeek;
    expect(last[2] & CHOP_BEAR).toBe(CHOP_BEAR);
    expect(last[2] & CHOP_MOVE).toBe(CHOP_MOVE);
  });
});

describe("metric 2: SPY closes recorded 29 Nov 2026", () => {
  const fixture = chopFixture as unknown as { closes: [string, number][] };
  const closes: Close[] = fixture.closes.map(([date, close]) => ({
    date,
    close,
  }));
  const all = chopWeeks(closes);

  test("the fixture ends on 2026-11-27, the half-day after Thanksgiving", () => {
    expect(closes.at(-1)?.date).toBe("2026-11-27");
  });

  test("week ending 2026-11-27: count 4, streak 4 (−2.7%, +2.6%, −8.6%, +5.6%)", () => {
    const latest = all.at(-1) as ChopWeek;
    expect(latest[0]).toBe("2026-11-27");
    expect(latest[1]).toBe(4);
    const streak = currentStreak(weeklyReturns(closes));
    expect(streak.map((w) => w.date)).toEqual([
      "2026-11-06",
      "2026-11-13",
      "2026-11-20",
      "2026-11-27",
    ]);
    expect(streak.map((w) => moveLabel(w.ret))).toEqual([
      "−2.7%",
      "+2.6%",
      "−8.6%",
      "+5.6%",
    ]);
    expect(all.filter(([, , f]) => f & CHOP_STREAK).map(([d]) => d)).toEqual(
      streak.map((w) => w.date)
    );
  });

  test("bear spans since 2016 are exactly 2020-02-19→2020-08-10 and 2022-01-03→2023-12-13", () => {
    expect(bearSpans(closes).filter((s) => s.start >= "2016-01-01")).toEqual([
      { start: "2020-02-19", end: "2020-08-10" },
      { start: "2022-01-03", end: "2023-12-13" },
    ]);
  });
});

describe("memoCloses (guardrail 1)", () => {
  test("one underlying call per ticker; every caller shares its result", async () => {
    const rows: Close[] = [{ date: "2026-11-27", close: 1 }];
    const fetch = vi.fn(async () => rows);
    const memo = memoCloses(fetch);
    const [a, b, c] = await Promise.all([
      memo("SPY"),
      memo("SPY"),
      memo("TQQQ"),
    ]);
    expect(a).toBe(rows);
    expect(b).toBe(rows);
    expect(c).toBe(rows);
    expect(fetch.mock.calls).toEqual([["SPY"], ["TQQQ"]]);
  });

  test("a rejected read is shared too, never retried", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("broker down");
    });
    const memo = memoCloses(fetch);
    const first = memo("SPY");
    const second = memo("SPY");
    await expect(first).rejects.toThrow("broker down");
    await expect(second).rejects.toThrow("broker down");
    expect(second).toBe(first);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("chopSpec shading stays inside the range (metric 3)", () => {
  // Weekly Fridays from 2019-01-04 to 2026-11-27, every week in a bear.
  const bearWeeks: ChopWeek[] = [];
  for (let d = "2019-01-04"; d <= "2026-11-27"; d = plus(d, 7)) {
    bearWeeks.push([d, 3, CHOP_BEAR, 0.001]);
  }
  const ms = (v: string) => Date.parse(v.replace(" ", "T") + "Z");
  const halfWeek = 3.5 * 86_400_000;

  test.each(["1Y", "5Y", "All"] as const)(
    "%s: every bear rect starts no earlier than half a week before the first bar",
    (range) => {
      const shown = weeksInRange(bearWeeks, range);
      const spec = chopSpec(shown);
      const x0 = ms(`${shown[0][0]} 00:00:00`);
      expect(spec.layout.shapes).toHaveLength(1);
      for (const s of spec.layout.shapes) {
        expect(ms(s.x0)).toBeGreaterThanOrEqual(x0 - halfWeek);
        expect(ms(s.x1)).toBeLessThanOrEqual(
          ms("2026-11-27 00:00:00") + halfWeek
        );
      }
    }
  );
});

describe("US-369: the panel's ?chop= range", () => {
  test("1y, 5y and all map to their ranges; the default is All", () => {
    expect(DEFAULT_CHOP_RANGE).toBe("All");
    expect(parseChopRange("1y")).toBe("1Y");
    expect(parseChopRange("5y")).toBe("5Y");
    expect(parseChopRange("all")).toBe("All");
  });

  test.each([null, "", "10y", "1Y", "bogus", "constructor"])(
    "%j falls back to All",
    (raw) => {
      expect(parseChopRange(raw)).toBe("All");
    }
  );

  test("each range round-trips through its parameter", () => {
    for (const r of ["1Y", "5Y", "All"] as const) {
      expect(parseChopRange(chopRangeParam(r))).toBe(r);
    }
  });
});
