/**
 * US-367: the chop panel's server load for /free/sigma-moves. SPY's stored
 * daily closes, the same read the sigma chart uses (the route shares one
 * read through memoCloses), turned into per-week [date, count, flag,
 * return] values ($lib/free/chop). The browser gets those weeks and the
 * latest fall from the high, never the closes.
 *
 * MockRepos: no API key; the closes come from the mock gRPC server.
 *
 * Nothing here throws: a failed read, no closes, or too few
 * weeks make the panel unavailable with the reason, worded as the sigma
 * chart's. Nothing is filled or defaulted.
 */
import {
  CHOP_WINDOW,
  chopWeeks,
  drawdownNow,
  type ChopSection,
} from "$lib/free/chop";
import type { Close } from "$lib/free/sigma";
import { fetchClosesByTicker } from "$lib/server/closes";
import type { FetchCloses } from "$lib/server/free-sigma";

const TICKER = "SPY";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * `fetch`, reading each ticker at most once: the first call's promise is
 * kept, so a later caller shares its result or its rejection. Make one per
 * request, never a module-level cache.
 */
export function memoCloses(fetch: FetchCloses): FetchCloses {
  const reads = new Map<string, Promise<Close[]>>();
  return (ticker) => {
    let read = reads.get(ticker);
    if (!read) {
      read = fetch(ticker);
      reads.set(ticker, read);
    }
    return read;
  };
}

export async function loadFreeChop(
  fetchCloses: FetchCloses = fetchClosesByTicker
): Promise<ChopSection> {
  const failed = (message: string): ChopSection => ({
    ok: false,
    message: `Unavailable: ${message}`,
  });
  let closes: Close[];
  try {
    closes = await fetchCloses(TICKER);
  } catch (e) {
    return failed(`the price service could not be read (${errorText(e)}).`);
  }
  if (!closes.length) return failed(`no closes are stored for ${TICKER}.`);
  const weeks = chopWeeks(closes);
  if (!weeks.length) {
    return failed(
      `${TICKER} has too few weekly returns stored; ${CHOP_WINDOW} are needed.`
    );
  }
  return { ok: true, data: { weeks, now: drawdownNow(closes) } };
}
