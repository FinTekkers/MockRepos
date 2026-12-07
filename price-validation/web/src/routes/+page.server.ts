import { loadValidation, type ValidationPageData } from "$lib/server/validation";

// The price-validation starter page: the recorded series from the mock gRPC
// server, the holiday calendars and the synthetic FedInvest case from data/.
// The page runs the checks in the browser with $lib/pv/checks.
export async function load(): Promise<ValidationPageData> {
  return loadValidation();
}
