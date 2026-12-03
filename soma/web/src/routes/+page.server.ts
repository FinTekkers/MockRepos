import { loadFreeSoma } from "$lib/server/free-soma";
import { mockNow } from "$lib/server/mock-clock";
import type { SomaPageWithHistory } from "$lib/free/soma";

// US-307: live SOMA Treasury holdings for /free/soma, for the H.4.1 week of
// ?asOf= (the Business date picker). A failed search makes every section
// unavailable; nothing falls back to a mock. US-317: Holdings over time is
// streamed after the rest (data.streamed.history).
// MockRepos: no API key (the searches go to the mock gRPC server), and
// "now" is the recording time ($lib/server/mock-clock), not new Date(), so
// the latest week is the recorded one.
export async function load({
  url,
}: {
  url: URL;
}): Promise<SomaPageWithHistory> {
  return loadFreeSoma(url.searchParams.get("asOf"), mockNow());
}
