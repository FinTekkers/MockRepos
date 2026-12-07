import { loadVol, type VolPageData } from "$lib/server/vol";

// The realized-vol starter page: the four tickers' recorded closes from the
// mock gRPC server. The page computes the volatilities in the browser with
// $lib/vol/vol.
export async function load(): Promise<VolPageData> {
  return loadVol();
}
