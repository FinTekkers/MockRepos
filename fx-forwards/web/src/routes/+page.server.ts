import { loadFx, type FxPageData } from "$lib/server/fx";

// The FX starter page: the six USD pairs' closes and the SOFR fixings from
// the mock gRPC server, plus the holiday calendars and illustrative deposit
// rates from data/. The page computes crosses, value dates and forward
// points in the browser with $lib/fx.
export async function load(): Promise<FxPageData> {
  return loadFx();
}
