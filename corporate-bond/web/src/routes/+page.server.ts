// MockRepos: ui-service's src/routes/free/corporate-bond/crwv-2030/+page.server.ts
// with two changes. The FT_HOMEPAGE_API_KEY read is gone: the mock services
// need no key, and getServiceConnection ($lib/grpc-auth) sends none.
// fetchFreeCorporateBond still takes a key and makes no call without one, so
// a fixed placeholder (not a key) is passed. And "now" is the recording's
// instant (data/index.json), not the clock: the default trade date is today
// in New York, and the mock valuation replays only the recorded trade date,
// so the page keeps rendering after that day.
import { fetchFreeCorporateBond } from "$lib/server/free-corporate-bond";
import type { CorporateBondPageData } from "$lib/free/corporateBond";
import index from "../../../data/index.json";

const NO_KEY = "mockrepos-no-key";

export async function load({
  url,
}: {
  url: URL;
}): Promise<CorporateBondPageData> {
  return fetchFreeCorporateBond(NO_KEY, url.searchParams, new Date(index.now));
}
