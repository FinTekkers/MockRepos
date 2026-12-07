import { loadFrns, type FrnPageData } from "$lib/server/frn";

// The FRN starter page: the recorded Treasury FRNs and the 13-week bill
// auction rates from the mock gRPC server. The page computes the daily
// index, accruals and coupons in the browser with $lib/frn.
export async function load(): Promise<FrnPageData> {
  return loadFrns();
}
