import { loadOptimizer, type OptPageData } from "$lib/server/optimizer";

// The portfolio-optimizer starter page: every ticker's recorded closes and
// the latest SOFR fixing from the mock gRPC server. The page estimates
// returns and covariance and runs the optimiser in the browser with
// $lib/opt/optimizer.
export async function load(): Promise<OptPageData> {
  return loadOptimizer();
}
