import { loadBreakeven } from "$lib/server/breakeven";
import type { BreakevenPageData } from "$lib/breakeven/types";

// The breakeven starter page: outstanding TIPS, notes and bonds with their
// FedInvest prices on the price date, and CPI-U, read over gRPC from the
// mock server. The page computes yields and breakevens with $lib/breakeven.
export async function load(): Promise<BreakevenPageData> {
  return loadBreakeven();
}
