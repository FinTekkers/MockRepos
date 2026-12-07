import { loadCa, type CaPageData } from "$lib/server/ca";

// The corporate-actions starter page: the synthetic series and actions from
// data/, adjusted on the server by $lib/ca/actions.
export function load(): CaPageData {
  return loadCa();
}
