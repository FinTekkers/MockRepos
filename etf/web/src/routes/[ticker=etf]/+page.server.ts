import { loadFreeEtf } from "$lib/server/free-etf";
import { mockNow } from "$lib/server/mock-clock";
import type { EtfPageData } from "$lib/free/etf";

// US-334: SPY's stored SecurityMetric series for /free/spy, with the flows
// and fee figures derived from them on the server; US-338 serves every fund
// in ETF_FUNDS here. Any other ticker is a 404 before any service call: the
// route's matcher (src/params/etf.ts) rejects it, and so does the loader.
// MockRepos: no API key (the series come from the mock gRPC server), and
// "now" is the recording time ($lib/server/mock-clock), not new Date(), so
// the page shows the recorded data as of the day it was recorded.
export async function load({
  params,
}: {
  params: { ticker: string };
}): Promise<EtfPageData> {
  return loadFreeEtf(params.ticker, mockNow());
}
