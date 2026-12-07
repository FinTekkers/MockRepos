import { loadTrackerPage } from "$lib/server/tracker-page";

// The settlement tracker over the synthetic trades in data/trades.json.
export function load() {
  return loadTrackerPage();
}
