import { loadLadderPage } from "$lib/server/ladder-page";

// The cash-flow ladder: the SOMA holdings (recorded positions and security
// terms, through the mock gRPC server), projected month by month for ten
// years. `?month=YYYY-MM` picks the month to drill into.
export async function load({ url }: { url: URL }) {
  return loadLadderPage(url.searchParams.get("month"));
}
