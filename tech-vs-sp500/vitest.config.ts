import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the page (web/src/tests, copied from ui-service: its load,
// pure functions, route and components) and the mock services
// (mock-services/test). The Svelte plugin without SvelteKit: the tests only
// need the $lib alias. Component tests run in jsdom, as in ui-service; the
// mock service tests in node. Every test file runs with the offline guard
// loaded, so any non-loopback network use fails the test.
export default defineConfig({
  plugins: [svelte({ hot: false, configFile: false, preprocess: vitePreprocess() })],
  resolve: {
    alias: {
      $lib: fileURLToPath(new URL("./web/src/lib", import.meta.url)),
    },
    // Svelte's client build for @testing-library/svelte in jsdom.
    conditions: process.env.VITEST ? ["browser"] : [],
  },
  test: {
    include: ["web/src/tests/**/*.test.ts", "mock-services/test/**/*.test.ts"],
    // As in ui-service: @testing-library/svelte cleans up between tests
    // through the global afterEach.
    globals: true,
    environment: "node",
    environmentMatchGlobs: [["web/src/tests/**", "jsdom"]],
    setupFiles: ["./shared/offline-guard.mjs", "./web/src/tests/setup.ts"],
  },
});
