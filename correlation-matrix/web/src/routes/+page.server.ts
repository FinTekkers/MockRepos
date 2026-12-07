import { loadCorr, type CorrPageData } from "$lib/server/corr";

// The correlation starter page: every ticker's recorded closes from the
// mock gRPC server. The page computes returns and correlations in the
// browser with $lib/corr/correlation.
export async function load(): Promise<CorrPageData> {
  return loadCorr();
}
