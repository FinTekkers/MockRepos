import { loadSofr } from "$lib/server/sofr";
import type { SofrPageData } from "$lib/sofr/types";

// The SOFR starter page: the recorded SOFR fixings from the mock gRPC
// server. The page compounds them in the browser with $lib/sofr.
export async function load(): Promise<SofrPageData> {
  return loadSofr();
}
