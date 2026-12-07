import { loadFund } from "$lib/server/fund";
import type { FundPageData } from "$lib/nav/types";

// The fund-nav starter page: the illustrative fund (data/fund.json), the
// synthetic orders (data/orders.json) and the recorded closes decoded from
// data/prices/. The page computes the NAV series in the browser with
// $lib/nav, so the swing-pricing switch recomputes without a round trip.
export function load(): FundPageData {
  return loadFund();
}
