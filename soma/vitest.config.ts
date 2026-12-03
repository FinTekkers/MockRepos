import { fileURLToPath } from "node:url";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Unit tests for the page (web/src/tests, copied from ui-service, with its
// components rendered in jsdom as ui-service's vitest.config.js does) and
// the mock services (mock-services/test, in node). The $app stubs are
// ui-service's. Every test file runs with the offline guard loaded, so any
// non-loopback network use fails the test.
export default defineConfig({
  plugins: [svelte({ configFile: false, hot: false, preprocess: vitePreprocess() })],
  resolve: {
    alias: {
      $lib: at("./web/src/lib"),
      "$app/stores": at("./web/src/tests/stubs/app-stores.ts"),
      "$app/navigation": at("./web/src/tests/stubs/app-navigation.ts"),
    },
    // Svelte's client runtime for component tests (onMount, events).
    conditions: ["browser"],
  },
  test: {
    globals: true,
    include: ["web/src/tests/**/*.test.ts", "mock-services/test/**/*.test.ts"],
    environment: "node",
    // The route's "now" is new Date() in tests, faked per test as in
    // ui-service (web/src/lib/server/mock-clock.ts).
    env: { MOCK_NOW: "system" },
    environmentMatchGlobs: [["web/src/tests/**", "jsdom"]],
    setupFiles: ["./shared/offline-guard.mjs", "./web/src/tests/setup.ts"],
  },
});
