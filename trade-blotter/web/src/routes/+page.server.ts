import { fail } from "@sveltejs/kit";
import { bookTrade, loadBlotterPage } from "$lib/server/blotter-page";

// The trade blotter: the universe with last prices, the blotter and the
// positions, all read from the mock ledger over gRPC. The "book" action
// validates a trade and books it with Transaction.CreateOrUpdate.
export async function load() {
  return loadBlotterPage();
}

export const actions = {
  book: async ({ request }: { request: Request }) => {
    const result = await bookTrade(await request.formData());
    return result.booked ? result : fail(400, result);
  },
};
