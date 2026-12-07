import { loadCurvePage } from "$lib/server/treasuries";
import type { CurvePageData } from "$lib/curve/types";

// The yield-curve starter page: the nominal Treasuries and their FedInvest
// prices on each curve date, from the mock gRPC server. The page builds the
// curves in the browser with $lib/curve.
export async function load(): Promise<CurvePageData> {
  return loadCurvePage();
}
