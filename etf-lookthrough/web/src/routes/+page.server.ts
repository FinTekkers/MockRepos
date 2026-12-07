import { loadLookthrough, type LookthroughPageData } from "$lib/server/lookthrough";

// The look-through starter page: the illustrative account priced at closes
// from the mock gRPC server, SPY's holdings from data/ (no holdings RPC yet).
export async function load(): Promise<LookthroughPageData> {
  return loadLookthrough();
}
