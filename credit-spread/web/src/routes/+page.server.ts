import { loadSpreadPage } from "$lib/server/spreads";
import type { SpreadPageData } from "$lib/curve/types";

// The credit-spread starter page: the bond, its closes, the Treasuries and
// their FedInvest prices on each close date, from the mock gRPC server. The
// page computes the spreads in the browser with $lib/spread.
export async function load(): Promise<SpreadPageData> {
  return loadSpreadPage();
}
