/**
 * The page's scenarios: the data as recorded, and two clearly labelled
 * SYNTHETIC variants built from data/synthetic/fedinvest-2026-11-27.json,
 * which reproduce the real FedInvest incident of 27 Nov 2026 (END OF DAY = 0
 * on every row; the loader of the time silently stored nothing):
 *
 *   recorded    the series exactly as FinTekkers holds them
 *   published   the feed's day stored as published: price 0, bid = SELL,
 *               ask = BUY (a 0 quote stays 0). The zero/negative and source
 *               outage rules fire.
 *   stored      what the loader stored: nothing for that day, for every
 *               series of that source. The missing and source outage rules
 *               fire; without them the gap is invisible.
 *
 * Rows a scenario adds are marked `synthetic: true`, and so is every
 * exception they raise.
 */
import type { Exception, Series, SyntheticFeed } from "./types";

export type ScenarioId = "recorded" | "published" | "stored";

export interface Scenario {
  id: ScenarioId;
  label: string;
  synthetic: boolean;
  description: string;
}

export function scenarios(feed: SyntheticFeed): Scenario[] {
  return [
    {
      id: "recorded",
      label: "Recorded",
      synthetic: false,
      description: "The series as FinTekkers holds them (recorded 7 Dec 2026).",
    },
    {
      id: "published",
      label: `Synthetic: ${feed.source} ${feed.date} as published`,
      synthetic: true,
      description: `SYNTHETIC. ${feed.source}'s ${feed.date} rows replaced by the file as published: END OF DAY 0 stored as the price, with its BUY/SELL quotes.`,
    },
    {
      id: "stored",
      label: `Synthetic: ${feed.source} ${feed.date} as the loader stored it`,
      synthetic: true,
      description: `SYNTHETIC. ${feed.source}'s ${feed.date} rows removed: the loader of the time skipped zero prices and silently stored nothing.`,
    },
  ];
}

/** The series with the scenario applied (new arrays; inputs untouched). */
export function applyScenario(series: Series[], feed: SyntheticFeed, id: ScenarioId): Series[] {
  if (id === "recorded") return series;
  const rows = new Map(feed.rows.map((r) => [r.cusip, r]));
  return series.map((s) => {
    if (s.source !== feed.source) return s;
    const kept = s.observations.filter((o) => o.date !== feed.date);
    const row = rows.get(s.id);
    if (id === "stored" || !row) return { ...s, observations: kept };
    const added = { date: feed.date, price: row.endOfDay, bid: row.sell, ask: row.buy, synthetic: true };
    return { ...s, observations: [...kept, added].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) };
  });
}

/** Marks as synthetic every exception a synthetic scenario touches: on the
 * feed's day, for the feed's source or one of its series. ("stored" removes
 * rows, so there is no synthetic row for checkMissing to see.) */
export function markScenario(exceptions: Exception[], series: Series[], feed: SyntheticFeed, id: ScenarioId): Exception[] {
  if (id === "recorded") return exceptions;
  const ids = new Set(series.filter((s) => s.source === feed.source).map((s) => s.id));
  return exceptions.map((e) =>
    (e.seriesId === feed.source || ids.has(e.seriesId)) && (e.from ?? e.date) <= feed.date && feed.date <= e.date
      ? { ...e, synthetic: true }
      : e
  );
}
