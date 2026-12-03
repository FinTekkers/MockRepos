import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the page (web/src/tests, copied from ui-service: its load,
// pure functions and components) and the mock services (mock-services/test).
// The Svelte plugin without SvelteKit: the tests need only the $lib and
// $ledger aliases. Component tests run in jsdom, as in ui-service; the mock
// service tests in node. Every test file runs with the offline guard loaded,
// so any non-loopback network use fails the test.
//
// scripts/record.ts also runs through this config (vite-node), for the
// aliases only.
const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [svelte({ hot: false, configFile: false, preprocess: vitePreprocess() })],
  resolve: {
    alias: {
      $lib: r("./web/src/lib"),
      $ledger: r("./shared/ledger.ts"),
      // Tests only: PlotlyChart's dynamic import gets a stub that draws
      // nothing (web/src/tests/plotly-stub.ts). The app uses the real one.
      ...(process.env.VITEST ? { "plotly.js-dist": r("./web/src/tests/plotly-stub.ts") } : {}),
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
