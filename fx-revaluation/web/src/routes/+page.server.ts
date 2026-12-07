import { loadReval, type RevalPageData } from "$lib/server/reval";

// The FX revaluation starter page: the six USD pairs' closes from the mock
// gRPC server, plus the illustrative book and synthetic local prices from
// data/. The page revalues and attributes in the browser with $lib/reval.
export async function load(): Promise<RevalPageData> {
  return loadReval();
}
