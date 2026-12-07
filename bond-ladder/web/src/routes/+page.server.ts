import { loadLadderPage } from "$lib/server/treasuries";
import type { LadderPageData } from "$lib/curve/types";

// The bond-ladder starter page: the nominal Treasuries and their FedInvest
// prices on the ladder date, from the mock gRPC server. The page builds the
// ladder in the browser with $lib/ladder.
export async function load(): Promise<LadderPageData> {
  return loadLadderPage();
}
