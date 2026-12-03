import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

/** Dev server only (npm run dev): no adapter is needed or configured.
 * `$ledger` is ../shared/ledger.ts, the project's one ledger-models loader. */
export default {
  preprocess: vitePreprocess(),
  kit: {
    alias: { $ledger: "../shared/ledger.ts" },
  },
};
