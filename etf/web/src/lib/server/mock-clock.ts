/**
 * MockRepos only (not in ui-service): the page's "now". The live route
 * passes `new Date()`, so the page's date (where every range ends, and how
 * old the latest share count is) moves with the calendar, while data/ holds
 * the series as they were when recorded. So by default the page runs at the
 * recording time (data/index.json `recordedAt`) and shows what the live
 * page showed then.
 *
 *   MOCK_NOW unset or "recorded"  the recording time (npm run dev / web)
 *   MOCK_NOW=system               new Date(), as the live route does; the
 *                                 unit tests use this (vitest.config.ts)
 *                                 and fake the clock per test, as in
 *                                 ui-service
 *   MOCK_NOW=<date string>        that time (later dates show the stale
 *                                 share-count warning, as the live page
 *                                 would with no new data)
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const INDEX = join(
  dirname(fileURLToPath(import.meta.url)),
  "..", "..", "..", "..", "data", "index.json"
);

export function mockNow(): Date {
  const setting = process.env.MOCK_NOW?.trim() || "recorded";
  if (setting === "system") return new Date();
  if (setting !== "recorded") return new Date(setting);
  const { recordedAt } = JSON.parse(readFileSync(INDEX, "utf8"));
  return new Date(recordedAt);
}
