import { defineConfig } from "vitest/config";

// Unit tests for the FIX parser, validator and converter (src/fix/) and
// the REST API (served on 127.0.0.1, port 0). Every test file runs with the offline guard loaded,
// so any non-loopback network use fails the test.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    setupFiles: ["./shared/offline-guard.mjs"],
  },
});
