import { loadDefaults, type MarketDefaults } from "$lib/server/defaults";

// The options pricer page: default spot (latest recorded SPY close) and rate
// (latest SOFR fixing) from data/. All pricing runs in the browser with
// $lib/options/bs and $lib/options/strategy.
export function load(): MarketDefaults {
  return loadDefaults();
}
