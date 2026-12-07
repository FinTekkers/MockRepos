/**
 * The SOFR maths over the recorded fixings (2 Dec 2024 – 4 Dec 2026).
 *
 * Independent check: a separate Python script (decimal arithmetic, a
 * calendar-day walk that starts a new factor on each business day) gave,
 * for the SOFR Averages published on Fri 4 Dec 2026:
 *   30-day 3.935358378711724 %, 90-day 3.889151786134518 %,
 *   180-day 3.785264213558871 %  (rounded: 3.93536, 3.88915, 3.78526);
 * for the interest period 31 Aug – 30 Nov 2026 (91 days), lag 2:
 *   plain 3.872255225518277 %, lookback 3.858721028289434 %,
 *   observation shift 3.856391454783869 % (observed 27 Aug – 25 Nov, 90
 *   days; interest on 10,000,000 = 97,481.006218);
 * and the index rebased to 1 on 2 Dec 2024: 1.084796977128127 on 4 Dec 2026.
 *
 * NY Fed's published 30/90/180-day averages are not in FinTekkers' data,
 * so these could not be checked against the published figures.
 */
import { describe, expect, test } from "vitest";
import {
  addDays,
  compound,
  daysBetween,
  interest,
  isBusinessDay,
  lagDate,
  lastUsableEnd,
  onOrBefore,
  rateFromIndex,
  roundPct,
  sofrAverage,
  sofrIndex,
  toSeries,
  type Compounded,
  type Result,
} from "$lib/sofr/sofr";
import { dateLabel, formatMoney, formatPct } from "$lib/sofr/format";
import { series } from "./fixtures";

const ok = (r: Result): Compounded => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("the calendar from the fixings", () => {
  test("501 business days; holidays and weekends have no fixing", () => {
    expect(series.dates).toHaveLength(501);
    expect([series.dates[0], series.dates.at(-1)]).toEqual(["2024-12-02", "2026-12-04"]);
    expect(isBusinessDay(series, "2026-11-26")).toBe(false); // Thanksgiving
    expect(isBusinessDay(series, "2026-04-03")).toBe(false); // Good Friday (SIFMA)
    expect(isBusinessDay(series, "2026-11-27")).toBe(true);
  });

  test("onOrBefore and lagDate count business days", () => {
    expect(series.dates[onOrBefore(series, "2026-11-29")]).toBe("2026-11-27");
    expect(lagDate(series, "2026-11-30", 2)).toBe("2026-11-25"); // skips Thanksgiving
    expect(lagDate(series, "2026-11-28", 1)).toBe("2026-11-25"); // a Saturday counts from Friday
    expect(lagDate(series, "2024-12-03", 5)).toBeUndefined();
    expect(onOrBefore(series, "2024-12-01")).toBe(-1);
  });

  test("toSeries converts percent, sorts and keeps one fixing per date", () => {
    const s = toSeries([
      { date: "2026-01-02", close: 3.5 },
      { date: "2026-01-01", close: 3.4 },
      { date: "2026-01-02", close: 3.6 },
    ]);
    expect(s.dates).toEqual(["2026-01-01", "2026-01-02"]);
    expect(s.rates[0]).toBeCloseTo(0.034, 15);
    expect(s.rates[1]).toBeCloseTo(0.036, 15);
  });

  test("the data can cover a period up to the weekday after the last fixing", () => {
    expect(lastUsableEnd(series)).toBe("2026-12-07");
    expect([daysBetween("2026-11-25", "2026-12-01"), addDays("2026-11-30", 7)]).toEqual([6, "2026-12-07"]);
  });
});

describe("compounding in arrears", () => {
  test("business-day weighting, by hand: Wed 25 Nov – Tue 1 Dec 2026", () => {
    // Wed 3.95 % for 2 days (Thanksgiving), Fri 3.98 % for 3, Mon 4.03 % for 1.
    const product = (1 + (0.0395 * 2) / 360) * (1 + (0.0398 * 3) / 360) * (1 + (0.0403 * 1) / 360);
    const r = ok(compound(series, "2026-11-25", "2026-12-01", { method: "plain", lag: 0 }));
    expect(r.rows.map((x) => [x.date, x.rate, x.days])).toEqual([
      ["2026-11-25", 0.0395, 2],
      ["2026-11-27", 0.0398, 3],
      ["2026-11-30", 0.0403, 1],
    ]);
    expect(r.rate).toBeCloseTo(((product - 1) * 360) / 6, 15);
    expect(r.rows.at(-1)!.cumulative).toBeCloseTo(product, 15);
  });

  test("a start on a weekend takes the preceding business day's fixing", () => {
    const r = ok(compound(series, "2026-11-28", "2026-12-01", { method: "plain", lag: 0 }));
    expect(r.rows.map((x) => [x.date, x.rateDate, x.days])).toEqual([
      ["2026-11-28", "2026-11-27", 2],
      ["2026-11-30", "2026-11-30", 1],
    ]);
  });

  test("31 Aug – 30 Nov 2026: plain, lookback 2 and shift 2 match the Python check", () => {
    const p = ok(compound(series, "2026-08-31", "2026-11-30", { method: "plain", lag: 2 }));
    const l = ok(compound(series, "2026-08-31", "2026-11-30", { method: "lookback", lag: 2 }));
    const s = ok(compound(series, "2026-08-31", "2026-11-30", { method: "shift", lag: 2 }));
    expect(p.rate).toBeCloseTo(0.03872255225518277, 13);
    expect(l.rate).toBeCloseTo(0.03858721028289434, 13);
    expect(s.rate).toBeCloseTo(0.03856391454783869, 13);
    expect([p.compoundingDays, l.compoundingDays, s.compoundingDays]).toEqual([91, 91, 90]);
    expect([s.observationStart, s.observationEnd]).toEqual(["2026-08-27", "2026-11-25"]);
    expect(interest(10_000_000, s)).toBeCloseTo(97481.006218, 5);
  });

  test("lookback keeps the interest period's weights; shift takes the observation period's", () => {
    const l = ok(compound(series, "2026-08-31", "2026-11-30", { method: "lookback", lag: 2 }));
    expect(l.rows[0]).toMatchObject({ date: "2026-08-31", rateDate: "2026-08-27", days: 1 });
    const fri = l.rows.find((r) => r.date === "2026-09-04")!; // Fri before Labor Day
    expect([fri.rateDate, fri.days]).toEqual(["2026-09-02", 4]);
    const s = ok(compound(series, "2026-08-31", "2026-11-30", { method: "shift", lag: 2 }));
    expect(s.rows[0]).toMatchObject({ date: "2026-08-27", rateDate: "2026-08-27", days: 1 });
    expect(s.rows[1]).toMatchObject({ date: "2026-08-28", days: 3 });
  });

  test("lag 0 lookback and shift equal plain", () => {
    const p = ok(compound(series, "2026-03-02", "2026-06-01", { method: "plain", lag: 0 })).rate;
    expect(ok(compound(series, "2026-03-02", "2026-06-01", { method: "lookback", lag: 0 })).rate).toBe(p);
    expect(ok(compound(series, "2026-03-02", "2026-06-01", { method: "shift", lag: 0 })).rate).toBe(p);
  });

  test("a constant rate compounds to its simple-equivalent formula", () => {
    const s = toSeries(
      Array.from({ length: 30 }, (_, i) => ({ date: addDays("2026-01-05", i), close: 4 }))
    );
    const r = ok(compound(s, "2026-01-05", "2026-01-25", { method: "plain", lag: 0 }));
    expect(r.rate).toBeCloseTo((((1 + 0.04 / 360) ** 20 - 1) * 360) / 20, 12);
  });

  test("periods the data cannot cover are refused with a reason", () => {
    expect(compound(series, "2026-12-01", "2026-12-08", { method: "plain", lag: 0 })).toMatchObject({ ok: false });
    expect(compound(series, "2024-12-02", "2025-01-02", { method: "lookback", lag: 2 })).toMatchObject({ ok: false });
    expect(compound(series, "2024-12-02", "2025-01-02", { method: "shift", lag: 2 })).toMatchObject({ ok: false });
    expect(compound(series, "2026-06-01", "2026-06-01", { method: "plain", lag: 0 })).toMatchObject({ ok: false });
    expect(compound(series, "2026-11-30", "2026-12-07", { method: "plain", lag: 0 }).ok).toBe(true);
  });
});

describe("SOFR Averages", () => {
  test("30/90/180-day averages on 4 Dec 2026 match the Python check", () => {
    const want = { 30: 0.03935358378711724, 90: 0.03889151786134518, 180: 0.03785264213558871 };
    for (const [n, rate] of Object.entries(want)) {
      expect(ok(sofrAverage(series, "2026-12-04", Number(n))).rate).toBeCloseTo(rate, 13);
    }
    expect(roundPct(ok(sofrAverage(series, "2026-12-04", 30)).rate)).toBe(3.93536);
  });

  test("the window is the N calendar days before publication", () => {
    const r = ok(sofrAverage(series, "2026-12-04", 30));
    expect([r.start, r.end, r.compoundingDays]).toEqual(["2026-11-04", "2026-12-04", 30]);
    expect(r.rows.at(-1)!.rateDate).toBe("2026-12-03");
  });
});

describe("SOFR Index (rebased)", () => {
  const idx = sofrIndex(series);

  test("starts at 1 and matches the Python check on 4 Dec 2026", () => {
    expect(idx[0]).toEqual({ date: "2024-12-02", index: 1 });
    expect(idx.at(-1)!.index).toBeCloseTo(1.084796977128127, 13);
  });

  test("the index ratio gives the same rate as compounding the period", () => {
    const at = (d: string) => idx.find((p) => p.date === d)!.index;
    const r = ok(compound(series, "2026-08-31", "2026-11-30", { method: "plain", lag: 0 }));
    expect(rateFromIndex(at("2026-08-31"), at("2026-11-30"), 91)).toBeCloseTo(r.rate, 14);
  });
});

test("format helpers", () => {
  expect(formatPct(0.0393535838)).toBe("3.93536%");
  expect(formatMoney(97481.006218)).toBe("97,481.01");
  expect(dateLabel("2026-11-27")).toBe("Fri 27 Nov 2026");
});
