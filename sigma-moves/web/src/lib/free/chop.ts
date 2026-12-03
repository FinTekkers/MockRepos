// US-367: /free/sigma-moves's "How choppy is the market?" panel. For each
// week (labelled with its Friday), how many of the trailing 13 weeks had an
// SPY weekly return of 2.5% or more either way; bear markets (a fall of 20%
// or more from a high, on daily closes) shaded; the current streak of big
// weeks highlighted. Pure functions only: the server load
// (src/lib/server/free-chop.ts) feeds them the same stored SPY closes the
// sigma chart reads, and sends the browser per-week values only.
import { dateLabel } from "./etf";
import { rangeStart, type Close, type Section, type SigmaRange } from "./sigma";

/** A big week: |weekly return| at least this. Exactly 2.5% counts. */
export const CHOP_THRESHOLD = 0.025;

/** Each bar counts the big weeks among this many, the week itself included. */
export const CHOP_WINDOW = 13;

/** A bear market: a fall of at least this from a high. Exactly 20% counts. */
export const BEAR_FALL = 0.2;

/** The y-axis runs 0 to this; it grows only for a 13-of-13 week. */
export const CHOP_Y_MAX = 12;

// Float slack at the 2.5% and 20% boundaries: 40 → 41 is 0.024999… in
// floating point, and must count as exactly 2.5%.
export const CHOP_EPS = 1e-9;

/** Flag bits on a ChopWeek. */
export const CHOP_MOVE = 1;
export const CHOP_STREAK = 2;
export const CHOP_BEAR = 4;

/** [Friday, big weeks of the trailing 13, flag bits, weekly return]. */
export type ChopWeek = [date: string, count: number, flag: number, ret: number];

export interface ChopData {
  /** Oldest first; the first is the 13th week of returns. */
  weeks: ChopWeek[];
  /** The latest close's fall from its running high, and that high's date. */
  now: { high: string; fall: number };
}

export type ChopSection = Section<ChopData>;

export interface WeeklyReturn {
  /** The week's Friday, even when the market was shut that day. */
  date: string;
  ret: number;
}

export interface BearSpan {
  /** The high's date. */
  start: string;
  /** The first close back at that high; null while still below it. */
  end: string | null;
}

const usable = (c: Close) => Number.isFinite(c.close) && c.close > 0;

/** Usable closes, oldest first; a repeated date keeps its last close. */
function cleanCloses(closes: Close[]): Close[] {
  const byDate = new Map<string, number>();
  for (const c of closes) {
    if (!usable(c)) continue;
    byDate.delete(c.date);
    byDate.set(c.date, c.close);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, close]) => ({ date, close }));
}

const DAY_MS = 86_400_000;

/** The Friday of `iso`'s Monday–Sunday week. */
function fridayOf(iso: string): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  const dow = new Date(t).getUTCDay();
  const offset = dow === 0 ? -2 : 5 - dow;
  return new Date(t + offset * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Each week's return, oldest first: the week's last close ÷ the previous
 * week's last close − 1. Weeks run Monday to Sunday and are labelled with
 * their Friday; a week with no close is skipped, never filled.
 */
export function weeklyReturns(closes: Close[]): WeeklyReturn[] {
  const weekClose = new Map<string, number>();
  for (const c of cleanCloses(closes)) weekClose.set(fridayOf(c.date), c.close);
  const weeks = [...weekClose.entries()];
  const out: WeeklyReturn[] = [];
  for (let i = 1; i < weeks.length; i++) {
    out.push({ date: weeks[i][0], ret: weeks[i][1] / weeks[i - 1][1] - 1 });
  }
  return out;
}

/** |ret| ≥ threshold, with float slack: exactly 2.5% counts. */
export function isBigMove(ret: number, threshold = CHOP_THRESHOLD): boolean {
  return Math.abs(ret) >= threshold - CHOP_EPS;
}

/**
 * Per week, the big weeks among weeks t − window + 1 … t. Weeks before the
 * window fills give no value, so the first lands on week `window`.
 */
export function chopCounts(
  weeks: WeeklyReturn[],
  window = CHOP_WINDOW
): { date: string; ret: number; count: number }[] {
  const out: { date: string; ret: number; count: number }[] = [];
  let count = 0;
  for (let i = 0; i < weeks.length; i++) {
    if (isBigMove(weeks[i].ret)) count++;
    if (i >= window && isBigMove(weeks[i - window].ret)) count--;
    if (i >= window - 1) out.push({ ...weeks[i], count });
  }
  return out;
}

/** The consecutive big weeks ending at the latest week; empty if it isn't. */
export function currentStreak(weeks: WeeklyReturn[]): WeeklyReturn[] {
  let i = weeks.length;
  while (i > 0 && isBigMove(weeks[i - 1].ret)) i--;
  return weeks.slice(i);
}

/**
 * Bear markets on daily closes: once a close is `fall` or more below the
 * running high, a span opens on the high's date and ends on the first close
 * at or above that high (null while still open). The high is fixed during
 * a span and resumes from the regaining close.
 */
export function bearSpans(closes: Close[], fall = BEAR_FALL): BearSpan[] {
  const out: BearSpan[] = [];
  let high: Close | null = null;
  let open: BearSpan | null = null;
  for (const c of cleanCloses(closes)) {
    if (!high) {
      high = c;
      continue;
    }
    const change = c.close / high.close - 1;
    if (open) {
      if (change >= -CHOP_EPS) {
        open.end = c.date;
        open = null;
        high = c;
      }
    } else if (c.close > high.close) {
      high = c;
    } else if (change <= -fall + CHOP_EPS) {
      open = { start: high.date, end: null };
      out.push(open);
    }
  }
  return out;
}

/** The latest close's fall from the highest close before or on it. */
export function drawdownNow(closes: Close[]): { high: string; fall: number } {
  const clean = cleanCloses(closes);
  if (!clean.length) return { high: "", fall: 0 };
  let high = clean[0];
  for (const c of clean) if (c.close >= high.close) high = c;
  const last = clean[clean.length - 1];
  return { high: high.date, fall: round(1 - last.close / high.close) };
}

/** 4 dp, never -0. */
function round(x: number): number {
  return Math.round(x * 1e4) / 1e4 || 0;
}

/**
 * The panel's weeks from daily closes. A week is flagged CHOP_BEAR when its
 * Friday lies inside a bear span (on or after the high, before the regain),
 * so shading can sit up to a week off the daily dates. Returns are rounded
 * after the flags are set, so rounding never moves a week across 2.5%.
 */
export function chopWeeks(closes: Close[]): ChopWeek[] {
  const weekly = weeklyReturns(closes);
  const streak = new Set(currentStreak(weekly).map((w) => w.date));
  const spans = bearSpans(closes);
  const inBear = (d: string) =>
    spans.some((s) => s.start <= d && (s.end === null || d < s.end));
  return chopCounts(weekly).map(({ date, ret, count }) => [
    date,
    count,
    (isBigMove(ret) ? CHOP_MOVE : 0) |
      (streak.has(date) ? CHOP_STREAK : 0) |
      (inBear(date) ? CHOP_BEAR : 0),
    round(ret),
  ]);
}

/** The weeks in `range`, by the same rule as the sigma chart's inRange. */
export function weeksInRange(weeks: ChopWeek[], range: SigmaRange): ChopWeek[] {
  if (!weeks.length) return weeks;
  const from = rangeStart(weeks[weeks.length - 1][0], range);
  return from === null ? weeks : weeks.filter(([d]) => d > from);
}

/** US-369: the panel's own range opens on All, to compare with 2018-2022. */
export const DEFAULT_CHOP_RANGE: SigmaRange = "All";

/** `?chop=1y` / `5y` / `all` to a range; anything else is the default. */
export function parseChopRange(raw: string | null): SigmaRange {
  if (raw === "1y") return "1Y";
  if (raw === "5y") return "5Y";
  return DEFAULT_CHOP_RANGE;
}

/** A range as its `?chop=` value: 1Y to 1y. */
export function chopRangeParam(range: SigmaRange): string {
  return range.toLowerCase();
}

/**
 * The Latest line's and the cards' values, from the full series so they
 * stay the same in every range. The 2022 peak is the highest count in a
 * week ending in 2022, the earliest such week on a tie.
 */
export function chopSummary(weeks: ChopWeek[]): {
  latest: ChopWeek | null;
  streak: ChopWeek[];
  peak2022: ChopWeek | null;
} {
  let i = weeks.length;
  while (i > 0 && weeks[i - 1][2] & CHOP_STREAK) i--;
  let peak2022: ChopWeek | null = null;
  for (const w of weeks) {
    if (w[0].startsWith("2022-") && (!peak2022 || w[1] > peak2022[1])) {
      peak2022 = w;
    }
  }
  return {
    latest: weeks.length ? weeks[weeks.length - 1] : null,
    streak: weeks.slice(i),
    peak2022,
  };
}

/** Runs of consecutive CHOP_BEAR weeks, as [first Friday, last Friday]. */
export function bearBands(weeks: ChopWeek[]): [string, string][] {
  const out: [string, string][] = [];
  let run: [string, string] | null = null;
  for (const [date, , flag] of weeks) {
    if (flag & CHOP_BEAR) {
      if (run) run[1] = date;
      else out.push((run = [date, date]));
    } else {
      run = null;
    }
  }
  return out;
}

const pct = (x: number, dp = 1) => `${(x * 100).toFixed(dp)}%`;

/** -0.0861 → "−8.6%" (U+2212), 0.0561 → "+5.6%", 0 → "0.0%". */
export function moveLabel(ret: number): string {
  const abs = pct(Math.abs(ret));
  if (abs === "0.0%") return abs;
  return `${ret < 0 ? "−" : "+"}${abs}`;
}

/** "1 week", "4 weeks". */
export function weeksLabel(n: number): string {
  return `${n} ${n === 1 ? "week" : "weeks"}`;
}

export const CHOP_TITLE = "How choppy is the market?";
export const CHOP_THRESHOLD_LABEL = pct(CHOP_THRESHOLD);
export const BEAR_FALL_LABEL = pct(BEAR_FALL, 0);

/** "Latest: 4 of the last 13 weeks moved 2.5% or more (week ending …)." */
export function latestLabel(week: ChopWeek): string {
  return `Latest: ${
    week[1]
  } of the last ${CHOP_WINDOW} weeks moved ${CHOP_THRESHOLD_LABEL} or more (week ending ${dateLabel(
    week[0]
  )}).`;
}

export const CHOP_INTRO = `Each bar counts how many of the trailing ${CHOP_WINDOW} weeks had an SPY move of ${CHOP_THRESHOLD_LABEL} or more, up or down. Bear markets are shaded; the current streak of big weeks is highlighted.`;

export const CHOP_METHOD_THRESHOLD = `A big week is an SPY weekly return of ${CHOP_THRESHOLD_LABEL} or more, up or down; exactly ${CHOP_THRESHOLD_LABEL} counts.`;

export const CHOP_METHOD_WINDOW = `Each bar counts the big weeks among the trailing ${CHOP_WINDOW}, that week included, so it runs from 0 to ${CHOP_WINDOW}. The first bar is the ${CHOP_WINDOW}th week of returns. The current streak is the run of consecutive big weeks ending at the latest week.`;

export const CHOP_METHOD_WEEKLY =
  "A weekly return runs from one week's last stored close (normally Friday's) to the next week's. Each week is labelled with its Friday, even when the market was shut that day.";

export const CHOP_METHOD_BEAR = `A bear market is a fall of ${BEAR_FALL_LABEL} or more from a high, on daily closes, shaded from that high until a close regains it. A week is shaded when its Friday falls inside one, so shading can sit up to a week off the daily dates.`;
