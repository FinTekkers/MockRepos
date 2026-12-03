/**
 * MockRepos only (not in ui-service): the page's "now". The live route
 * passes `new Date()`, so the latest H.4.1 week moves with the calendar;
 * data/ holds the searches for the week that was current when it was
 * recorded. So by default the page runs at the recording time
 * (data/index.json `recordedAt`) and always shows the recorded week.
 *
 *   MOCK_NOW unset or "recorded"  the recording time (npm run dev / web)
 *   MOCK_NOW=system               new Date(), as the live route does; the
 *                                 unit tests use this (vitest.config.ts)
 *                                 and fake the clock per test, as in
 *                                 ui-service
 *   MOCK_NOW=<date string>        that time (a week the mock has not
 *                                 recorded shows "Unavailable")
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
