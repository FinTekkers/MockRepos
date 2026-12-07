import { loadRecon, type ReconPage } from "$lib/server/recon-load";

// The recon page: ?trader=, ?custodian= (portfolio names) and ?asOf= pick
// the two Position.Search calls; $lib/server/recon-load.ts makes them and
// reconciles the answers.
export async function load({ url }: { url: URL }): Promise<ReconPage> {
  return loadRecon(url.searchParams);
}
