import { loadFreeSigma } from "$lib/server/free-sigma";
import { loadFreeChop, memoCloses } from "$lib/server/free-chop";
import { fetchClosesByTicker } from "$lib/server/closes";
import type { SigmaPageData } from "$lib/free/sigma";
import type { ChopSection } from "$lib/free/chop";

// US-341: SPY's and TQQQ's stored closes for /free/sigma-moves, with each
// day's σ move computed on the server. MockRepos: read from the mock gRPC
// server (no broker, no API key); a failed read makes a fund unavailable,
// as on the live page.
// US-367: the chop panel uses the same SPY closes. Both loads share one
// per-request memo, so SPY is read once; each fails on its own.
export async function load(): Promise<SigmaPageData & { chop: ChopSection }> {
  const fetchCloses = memoCloses(fetchClosesByTicker);
  const [sigma, chop] = await Promise.all([
    loadFreeSigma(fetchCloses),
    loadFreeChop(fetchCloses),
  ]);
  return { ...sigma, chop };
}
