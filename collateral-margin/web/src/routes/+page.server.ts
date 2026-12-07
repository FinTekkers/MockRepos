import { loadMarginPage } from "$lib/server/treasuries";
import type { MarginPageData } from "$lib/margin/types";

// The collateral-margin starter page: the pool's Treasuries and their
// FedInvest prices on both margin dates from the mock gRPC server, valued
// against the illustrative agreements in data/. All the maths runs here.
export async function load(): Promise<MarginPageData> {
  return loadMarginPage();
}
