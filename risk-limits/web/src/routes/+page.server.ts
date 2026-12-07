import { fail } from "@sveltejs/kit";
import { loadRiskPage, tryTrade } from "$lib/server/risk-page";

// The risk limits monitor: the book (recorded positions and their
// valuations, through the mock gRPC server), each limit's utilisation and
// status, and the alert log. The "trade" action is the safeguard's
// pre-trade check; it books nothing.
export async function load() {
  return loadRiskPage();
}

export const actions = {
  trade: async ({ request }: { request: Request }) => {
    const result = await tryTrade(await request.formData());
    return result.error ? fail(400, result) : result;
  },
};
