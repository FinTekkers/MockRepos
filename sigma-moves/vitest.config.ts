import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the pure page logic (web/src/tests, copied from ui-service)
// and the mock services (mock-services/test). No SvelteKit plugin: the
// tests only need the $lib alias. Every test file runs with the offline
// guard loaded, so any non-loopback network use fails the test.
export default defineConfig({
  resolve: {
    alias: {
      $lib: fileURLToPath(new URL("./web/src/lib", import.meta.url)),
    },
  },
  test: {
    include: ["web/src/tests/**/*.test.ts", "mock-services/test/**/*.test.ts"],
    environment: "node",
    setupFiles: ["./shared/offline-guard.mjs"],
  },
});
