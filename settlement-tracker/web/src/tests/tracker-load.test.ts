// The server load over the committed data/: the synthetic trades and the
// illustrative rates, through the tracker functions. One figure is
// re-computed independently, straight from the JSON with its own
// day count, as a second check.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { DATA_DIR, loadTrackerPage } from "$lib/server/tracker-page";

const data = loadTrackerPage();

describe("tracker load over data/", () => {
  test("as of 7 Dec 2026, every status present, every ageing bucket filled", () => {
    expect(data.asOf).toBe("2026-12-07");
    expect(new Set(data.rows.map((r) => r.status))).toEqual(new Set(["PENDING", "MATCHED", "SETTLED", "FAILED"]));
    expect(data.aging.every((l) => l.count > 0)).toBe(true);
    expect(data.aging.reduce((s, l) => s + l.count, 0)).toBe(data.summary.failing.count);
    expect(data.counterparties).toEqual(["CP-ALPHA", "CP-BRAVO", "CP-CHARLIE", "CP-DELTA"]);
  });

  test("today's settlements are the trades due on the as-of date", () => {
    expect(data.today.length).toBe(data.summary.dueToday.count);
    expect(data.today.every((r) => r.expectedSettle === data.asOf)).toBe(true);
    expect(data.today.length).toBeGreaterThanOrEqual(3);
  });

  test("open-fail penalties agree with an independent count over the raw JSON", () => {
    const raw = JSON.parse(readFileSync(join(DATA_DIR, "trades.json"), "utf8"));
    const rates = JSON.parse(readFileSync(join(DATA_DIR, "penalty-rates.json"), "utf8")).bpPerDay;
    // Holidays in the window, listed by hand; weekdays counted with a plain loop.
    const holidays = new Set(["2026-11-11", "2026-11-26"]);
    const biz = (d: Date) => d.getUTCDay() % 6 !== 0 && !holidays.has(d.toISOString().slice(0, 10));
    const next = (iso: string, k: number) => {
      const d = new Date(`${iso}T00:00:00Z`);
      while (k > 0) {
        d.setUTCDate(d.getUTCDate() + 1);
        if (biz(d)) k--;
      }
      return d.toISOString().slice(0, 10);
    };
    let total = 0;
    for (const t of raw.trades) {
      const due = next(t.tradeDate, t.settlementCycle ?? 1);
      if (t.settledOn !== null || due >= raw.asOf) continue;
      let days = 0;
      for (let d = due; d < raw.asOf; ) {
        d = next(d, 1);
        if (d <= raw.asOf) days++;
      }
      const value = t.assetClass === "EQUITY" ? t.quantity * t.price : (t.quantity * t.price) / 100;
      total += (value * rates[t.assetClass] * days) / 10_000;
    }
    expect(data.summary.openPenalties).toBeCloseTo(total, 6);
  });
});
