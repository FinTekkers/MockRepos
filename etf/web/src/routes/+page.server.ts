import { redirect } from "@sveltejs/kit";

// MockRepos only: the live pages are /free/etf/spy and /free/etf/tqqq; here
// they are /spy and /tqqq, and / goes to the first fund.
export function load(): never {
  throw redirect(307, "/spy");
}
