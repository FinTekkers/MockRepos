import { loadCpi } from "$lib/server/cpi";
import type { CpiPageData } from "$lib/cpi/types";

// The CPI calculator starter page: every CPI-U NSA monthly level from the
// mock gRPC server. The page does the calculator and the YoY table in the
// browser with $lib/cpi/calc.
export async function load(): Promise<CpiPageData> {
  return loadCpi();
}
