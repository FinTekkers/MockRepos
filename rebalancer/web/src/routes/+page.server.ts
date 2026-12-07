import { loadRebalancer, type RebalPageData } from "$lib/server/rebalancer";

// The rebalancer starter page: the illustrative account and targets from
// data/, and the recorded closes of its tickers from the mock gRPC server.
// Drift and trades are computed in the browser with $lib/rebal.
export async function load(): Promise<RebalPageData> {
  return loadRebalancer();
}
