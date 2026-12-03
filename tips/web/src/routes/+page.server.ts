// MockRepos: ui-service's src/routes/free/tips/+page.server.ts with two
// changes. The FT_HOMEPAGE_API_KEY read is gone: the mock services need no
// key, and getServiceConnection ($lib/grpc-auth) sends none. fetchFreeTips
// still takes a key and makes no call without one, so a fixed placeholder
// (not a key) is passed. And "today" is the recording's date
// (data/index.json), not the clock: the load picks the latest price within
// 7 days of today, so the recorded data keeps rendering after that week.
import { fetchFreeTips } from "$lib/server/free-tips";
import type { TipsPageData } from "$lib/free/tips";
import index from "../../../data/index.json";

const NO_KEY = "mockrepos-no-key";

export async function load(): Promise<TipsPageData> {
  return fetchFreeTips(NO_KEY, new Date(index.today));
}
