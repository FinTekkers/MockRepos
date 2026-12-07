/**
 * Data-quality checks on daily price series: plain functions, no I/O, run
 * by the page in the browser and by the tests.
 *
 *   checkStale         the same price on N or more consecutive priced days
 *   checkMissing       expected business days with no row, or a row with no
 *                      price (runs of consecutive days become one exception)
 *   checkNonPositive   a price, bid or ask of zero or below
 *   checkSpike         |log return| > k × σ of the previous `window` returns
 *   checkBidAsk        bid above ask (inverted), or bid equal to ask (locked)
 *   checkDuplicate     more than one row for a date (same values: low;
 *                      different values: high, the checks use the last)
 *   checkSourceOutage  on one day, most of a source's series missing, without
 *                      a price, or zero (the whole loader failed, not one row)
 *   runChecks          all of the above, sorted by severity then newest first
 *
 * Every check reads only observations dated on or before thresholds.asOf.
 * Dates are UTC calendar dates (YYYY-MM-DD); a series is expected on the
 * days its calendar (calendars.ts) is open.
 *
 * Extend here: per-series thresholds (a bill and BTCUSD hardly share a
 * spike k), cross-source checks (FedInvest vs another Treasury price), a
 * check that a price sits inside its own bid/ask once the quotes and the
 * close are taken at the same time (FedInvest's BUY/SELL are mid-day
 * quotes, so its end-of-day price is often outside them), suppressing a
 * known holiday-eve gap, and storing acknowledged exceptions so a reviewed
 * one is not raised again.
 */
import { addDays, expectedDays, isExpected } from "./calendars";
import type { Exception, Holidays, Observation, Rule, Series, Severity, Thresholds } from "./types";

export const DEFAULT_THRESHOLDS: Omit<Thresholds, "asOf"> = {
  staleDays: 3,
  spikeK: 5,
  spikeWindow: 20,
  outageShare: 0.5,
};

export const SEVERITY_ORDER: Severity[] = ["critical", "high", "medium", "low"];

export const RULE_LABELS: Record<Rule, string> = {
  stale: "Stale",
  missing: "Missing",
  nonPositive: "Zero / negative",
  spike: "Spike",
  bidAsk: "Bid / ask",
  duplicate: "Duplicate",
  sourceOutage: "Source outage",
};

/** The series' observations up to asOf, oldest first, one per date (the
 * last one wins if a date repeats). */
export function upTo(observations: Observation[], asOf: string): Observation[] {
  const byDate = new Map<string, Observation>();
  for (const o of observations) if (o.date <= asOf) byDate.set(o.date, o);
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const fmt = (v: number) => String(Number(v.toPrecision(10)));

/** Runs of N or more consecutive priced observations whose price does not
 * change: "unchanged for N days" means N repeats of the first day's price.
 * Days without a price neither break nor extend a run. */
export function checkStale(s: Series, t: Thresholds): Exception[] {
  const out: Exception[] = [];
  const priced = upTo(s.observations, t.asOf).filter((o) => o.price !== null && o.price > 0);
  let start = 0;
  const flush = (end: number) => {
    const repeats = end - start;
    if (repeats >= t.staleDays) {
      out.push({
        rule: "stale",
        severity: repeats >= 2 * t.staleDays ? "high" : "medium",
        seriesId: s.id,
        from: priced[start].date,
        date: priced[end].date,
        value: priced[end].price!,
        message: `${fmt(priced[end].price!)} unchanged for ${repeats} days (${priced[start].date} to ${priced[end].date})`,
        synthetic: priced.slice(start, end + 1).some((o) => o.synthetic) || undefined,
      });
    }
  };
  for (let i = 1; i <= priced.length; i++) {
    if (i === priced.length || priced[i].price !== priced[i - 1].price) {
      flush(i - 1);
      start = i;
    }
  }
  return out;
}

/** Expected days (from the series' first observation to asOf) with no row,
 * and rows with no price. Consecutive expected days of the same kind become
 * one exception: no row is high (critical from 3 days: the feed stopped);
 * a row with bid/ask but no price is medium. */
export function checkMissing(s: Series, t: Thresholds, holidays: Holidays): Exception[] {
  const obs = upTo(s.observations, t.asOf);
  if (!obs.length) return [];
  const byDate = new Map(obs.map((o) => [o.date, o]));
  type Kind = "none" | "quotesOnly" | "empty";
  const kindOf = (d: string): Kind | null => {
    const o = byDate.get(d);
    if (!o) return "none";
    if (o.price !== null) return null;
    return o.bid !== null || o.ask !== null ? "quotesOnly" : "empty";
  };
  const out: Exception[] = [];
  let run: { kind: Kind; days: string[] } | null = null;
  const flush = () => {
    if (!run) return;
    const n = run.days.length;
    const from = run.days[0];
    const to = run.days[n - 1];
    const span = n === 1 ? from : `${from} to ${to}`;
    const what =
      run.kind === "none"
        ? `no price stored`
        : run.kind === "quotesOnly"
          ? `bid/ask stored but no price`
          : `a row with no price, bid or ask`;
    out.push({
      rule: "missing",
      severity: run.kind === "quotesOnly" ? "medium" : n >= 3 ? "critical" : "high",
      seriesId: s.id,
      ...(n > 1 ? { from } : {}),
      date: to,
      message: `${n} business day${n === 1 ? "" : "s"}: ${what} (${span})`,
      synthetic: run.days.some((d) => byDate.get(d)?.synthetic) || undefined,
    });
    run = null;
  };
  for (const d of expectedDays(obs[0].date, t.asOf, s.calendar, holidays)) {
    const kind = kindOf(d);
    if (kind === null) {
      flush();
      continue;
    }
    if (run && run.kind !== kind) flush();
    run ??= { kind, days: [] };
    run.days.push(d);
  }
  flush();
  return out;
}

/** Any price, bid or ask of zero or below: critical, one per row. */
export function checkNonPositive(s: Series, t: Thresholds): Exception[] {
  const out: Exception[] = [];
  for (const o of upTo(s.observations, t.asOf)) {
    const bad = (["price", "bid", "ask"] as const).filter((k) => o[k] !== null && o[k]! <= 0);
    if (!bad.length) continue;
    out.push({
      rule: "nonPositive",
      severity: "critical",
      seriesId: s.id,
      date: o.date,
      value: o[bad[0]]!,
      message: bad.map((k) => `${k} ${fmt(o[k]!)}`).join(", "),
      synthetic: o.synthetic || undefined,
    });
  }
  return out;
}

/** Sample standard deviation (n − 1). */
export function stdev(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (xs.length - 1));
}

/** Log returns between consecutive positive prices, dated on the later day. */
export function logReturns(s: Series, asOf: string): { date: string; r: number; price: number; synthetic?: boolean }[] {
  const priced = upTo(s.observations, asOf).filter((o) => o.price !== null && o.price > 0);
  return priced.slice(1).map((o, i) => ({
    date: o.date,
    r: Math.log(o.price! / priced[i].price!),
    price: o.price!,
    ...(o.synthetic || priced[i].synthetic ? { synthetic: true } : {}),
  }));
}

/** |r| > k × σ, σ the sample stdev of the `window` returns before it (the
 * first `window` returns are never flagged). Above 2k σ is high, else
 * medium. A single bad print usually flags twice: the jump and the return. */
export function checkSpike(s: Series, t: Thresholds): Exception[] {
  const rets = logReturns(s, t.asOf);
  const out: Exception[] = [];
  for (let i = t.spikeWindow; i < rets.length; i++) {
    const sigma = stdev(rets.slice(i - t.spikeWindow, i).map((x) => x.r));
    const { r, date, price, synthetic } = rets[i];
    if (!(sigma > 0)) continue;
    const z = Math.abs(r) / sigma;
    if (z <= t.spikeK) continue;
    out.push({
      rule: "spike",
      severity: z > 2 * t.spikeK ? "high" : "medium",
      seriesId: s.id,
      date,
      value: price,
      message: `${r >= 0 ? "+" : ""}${(r * 100).toFixed(2)}% is ${z.toFixed(1)}σ (σ ${(sigma * 100).toFixed(3)}% over ${t.spikeWindow} days)`,
      ...(synthetic ? { synthetic } : {}),
    });
  }
  return out;
}

/** Where both quotes exist: bid > ask is high (inverted, e.g. buy and sell
 * swapped by the loader); bid = ask is low (locked: worth a look). */
export function checkBidAsk(s: Series, t: Thresholds): Exception[] {
  const out: Exception[] = [];
  for (const o of upTo(s.observations, t.asOf)) {
    if (o.bid === null || o.ask === null || o.bid <= 0 || o.ask <= 0 || o.bid < o.ask) continue;
    const inverted = o.bid > o.ask;
    out.push({
      rule: "bidAsk",
      severity: inverted ? "high" : "low",
      seriesId: s.id,
      date: o.date,
      value: o.bid,
      message: `${inverted ? "inverted" : "locked"}: bid ${fmt(o.bid)} ${inverted ? ">" : "="} ask ${fmt(o.ask)}`,
      synthetic: o.synthetic || undefined,
    });
  }
  return out;
}

/** Dates with more than one row. Rows that agree on price, bid and ask
 * are low (a double load); rows that disagree are high (which is right?). */
export function checkDuplicate(s: Series, t: Thresholds): Exception[] {
  const byDate = new Map<string, Observation[]>();
  for (const o of s.observations) if (o.date <= t.asOf) byDate.set(o.date, [...(byDate.get(o.date) ?? []), o]);
  const out: Exception[] = [];
  for (const [date, rows] of byDate) {
    if (rows.length < 2) continue;
    const key = (o: Observation) => `${o.price}|${o.bid}|${o.ask}`;
    const same = rows.every((o) => key(o) === key(rows[0]));
    out.push({
      rule: "duplicate",
      severity: same ? "low" : "high",
      seriesId: s.id,
      date,
      message: `${rows.length} rows for one day, ${same ? "identical" : "with different values"}: ${rows.map((o) => (o.price === null ? "no price" : fmt(o.price))).join(" / ")}`,
      synthetic: rows.some((o) => o.synthetic) || undefined,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** One source, one day: of the source's series that expect the day (and
 * have started by then), the share with no row, no price, or a price of
 * zero or below. Above `outageShare`, with at least two series expected,
 * the whole source is flagged critical. */
export function checkSourceOutage(series: Series[], t: Thresholds, holidays: Holidays): Exception[] {
  const out: Exception[] = [];
  const bySource = new Map<string, Series[]>();
  for (const s of series) bySource.set(s.source, [...(bySource.get(s.source) ?? []), s]);
  for (const [source, group] of bySource) {
    const prepared = group
      .map((s) => ({ s, obs: new Map(upTo(s.observations, t.asOf).map((o) => [o.date, o])) }))
      .filter((g) => g.obs.size);
    if (prepared.length < 2) continue;
    const first = [...prepared.map((g) => [...g.obs.keys()][0])].sort()[0];
    for (let d = first; d <= t.asOf; d = addDays(d, 1)) {
      const expected = prepared.filter((g) => isExpected(d, g.s.calendar, holidays) && [...g.obs.keys()][0] <= d);
      if (expected.length < 2) continue;
      const bad = expected.filter((g) => {
        const o = g.obs.get(d);
        return !o || o.price === null || o.price <= 0;
      });
      if (bad.length / expected.length <= t.outageShare) continue;
      out.push({
        rule: "sourceOutage",
        severity: "critical",
        seriesId: source,
        date: d,
        message: `${source}: ${bad.length} of ${expected.length} series missing, without a price, or zero (${bad.map((g) => g.s.id).join(", ")})`,
        synthetic: expected.some((g) => g.obs.get(d)?.synthetic) || undefined,
      });
    }
  }
  return out;
}

const rank = (s: Severity) => SEVERITY_ORDER.indexOf(s);

/** Severity first, then newest first, then series. */
export function sortExceptions(xs: Exception[]): Exception[] {
  return [...xs].sort(
    (a, b) =>
      rank(a.severity) - rank(b.severity) ||
      (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) ||
      a.seriesId.localeCompare(b.seriesId) ||
      a.rule.localeCompare(b.rule)
  );
}

/** Every check on every series (series that failed to load are skipped). */
export function runChecks(series: Series[], t: Thresholds, holidays: Holidays): Exception[] {
  const ok = series.filter((s) => !s.error);
  const per = ok.flatMap((s) => [
    ...checkStale(s, t),
    ...checkMissing(s, t, holidays),
    ...checkNonPositive(s, t),
    ...checkSpike(s, t),
    ...checkBidAsk(s, t),
    ...checkDuplicate(s, t),
  ]);
  return sortExceptions([...per, ...checkSourceOutage(ok, t, holidays)]);
}

/** Exceptions per severity, every severity present (0 when none). */
export function countBySeverity(xs: Exception[]): Record<Severity, number> {
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const x of xs) counts[x.severity]++;
  return counts;
}

/** Checks a thresholds object a viewer edited; returns the problems. */
export function thresholdProblems(t: Thresholds): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(t.staleDays) || t.staleDays < 1) problems.push("stale days must be a whole number of 1 or more");
  if (!(t.spikeK > 0)) problems.push("spike k must be above 0");
  if (!Number.isInteger(t.spikeWindow) || t.spikeWindow < 2) problems.push("spike window must be a whole number of 2 or more");
  if (!(t.outageShare >= 0 && t.outageShare < 1)) problems.push("outage share must be from 0 up to (not including) 1");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.asOf)) problems.push("as of must be a date");
  return problems;
}
