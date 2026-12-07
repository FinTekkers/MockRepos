import { loadPerformance } from "$lib/server/performance";
import type { PerfPageData } from "$lib/perf/types";

// The portfolio-performance starter page: the synthetic portfolio from
// data/portfolio.json and the recorded closes of its tickers and SPY from
// the mock gRPC server. The page computes values and returns in the browser
// with $lib/perf.
export async function load(): Promise<PerfPageData> {
  return loadPerformance();
}
