// The offline guard (shared/offline-guard.mjs, loaded for every test by
// vitest.config.ts): non-loopback network use fails loudly; loopback works.
import dns from "node:dns";
import net from "node:net";
import { describe, expect, test } from "vitest";
import { isLoopback } from "../../../shared/offline-guard.mjs";

describe("offline guard", () => {
  test("blocks a socket to a public address", () => {
    expect(() => net.connect(443, "93.184.216.34")).toThrow(/Offline guard/);
  });

  test("blocks a DNS lookup", () => {
    expect(() => dns.lookup("www.fintekkers.org", () => {})).toThrow(/Offline guard/);
  });

  test("blocks dns.promises.lookup and resolvers", async () => {
    await expect(dns.promises.lookup("fonts.googleapis.com")).rejects.toThrow(/Offline guard/);
    expect(() => dns.resolve4("registry.npmjs.org", () => {})).toThrow(/Offline guard/);
  });

  test("blocks fetch to a remote URL", async () => {
    await expect(fetch("https://cdn.jsdelivr.net/")).rejects.toThrow(/Offline guard/);
  });

  test("allows loopback only", () => {
    for (const h of ["127.0.0.1", "127.1.2.3", "::1", "[::1]", "localhost"]) {
      expect(isLoopback(h), h).toBe(true);
    }
    for (const h of ["10.0.0.1", "0.0.0.0", "fintekkers.org", "::"]) {
      expect(isLoopback(h), h).toBe(false);
    }
  });
});
