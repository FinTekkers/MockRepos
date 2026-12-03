import { loadFreeTechVsSp500 } from "$lib/server/free-tech-vs-sp500";
import type { TechVsSp500PageData } from "$lib/free/techVsSp500";

// US-339: XLK's and SPY's stored closes for /free/tech-vs-sp500, with the
// drawdown of their ratio computed on the server. MockRepos: read from the
// mock gRPC server (no broker, no API key), so the FT_HOMEPAGE_API_KEY
// argument is gone. A failed read makes the page unavailable; nothing falls
// back to a mock.
export async function load(): Promise<TechVsSp500PageData> {
  return loadFreeTechVsSp500();
}
