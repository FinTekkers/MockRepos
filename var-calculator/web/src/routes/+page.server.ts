import { loadVar, type VarPageData } from "$lib/server/var";

// The VaR starter page: the portfolio's recorded closes from the mock gRPC
// server and the illustrative holdings from data/. The page computes the
// risk figures in the browser with $lib/var/risk.
export async function load(): Promise<VarPageData> {
  return loadVar();
}
