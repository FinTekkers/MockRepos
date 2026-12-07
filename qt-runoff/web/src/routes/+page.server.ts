import { loadRunoffPage } from "$lib/server/runoff-page";

// QT runoff: the SOMA Treasury holdings (recorded positions and security
// terms, through the mock gRPC server), what matures each month for 24
// months, and the runoff under the caps in data/assumptions.json.
export async function load() {
  return loadRunoffPage();
}
