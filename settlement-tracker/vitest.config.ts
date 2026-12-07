import { fileURLToPath } from "node:url";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Unit tests for the web app (web/src/tests: the calendar and tracker
// functions, the server load over data/, the page rendered in jsdom) and
// the offline guard and data checks (tests/). There are no mock services.
// Every test file runs with the offline guard loaded, so any non-loopback
// network use fails the test.
export default defineConfig({
  plugins: [svelte({ configFile: false, hot: false, preprocess: vitePreprocess() })],
  resolve: {
    alias: { $lib: at("./web/src/lib") },
    // Svelte's client runtime for component tests.
    conditions: ["browser"],
  },
  test: {
    globals: true,
    include: ["web/src/tests/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
    environmentMatchGlobs: [["web/src/tests/**/*-page.test.ts", "jsdom"]],
    setupFiles: ["./shared/offline-guard.mjs", "./web/src/tests/setup.ts"],
  },
});
