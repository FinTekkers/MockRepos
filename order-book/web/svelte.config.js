import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

/** Dev server only (npm run dev): no adapter is needed or configured. */
export default {
  preprocess: vitePreprocess(),
  kit: {},
};
