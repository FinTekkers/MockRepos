import { fileURLToPath } from "node:url";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Unit tests for the web app (web/src/tests: the recon functions, the
// server load and the page, rendered in jsdom) and the mock service
// (mock-services/test, in node). Every test file runs with the offline
// guard loaded, so any non-loopback network use fails the test.
export default defineConfig({
  plugins: [svelte({ configFile: false, hot: false, preprocess: vitePreprocess() })],
  resolve: {
    alias: {
      $lib: at("./web/src/lib"),
    },
    // Svelte's client runtime for component tests (onMount, events).
    conditions: ["browser"],
  },
  test: {
    globals: true,
    include: ["web/src/tests/**/*.test.ts", "mock-services/test/**/*.test.ts"],
    environment: "node",
    environmentMatchGlobs: [["web/src/tests/**", "jsdom"]],
    setupFiles: ["./shared/offline-guard.mjs", "./web/src/tests/setup.ts"],
  },
});
