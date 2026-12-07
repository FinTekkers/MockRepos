/**
 * The date the holdings are as of: data/index.json `asOf`, the H.4.1 week
 * the data was recorded for.
 *
 *   MOCK_DATA_DIR   the data folder (default: the project's data/)
 *   LADDER_AS_OF    another date (not in the recording, so the load fails
 *                   with the mock's INVALID_ARGUMENT)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function dataDir(): string {
  return process.env.MOCK_DATA_DIR ?? fileURLToPath(new URL("../../../../data/", import.meta.url));
}

export function ladderAsOf(): string {
  const env = process.env.LADDER_AS_OF?.trim();
  if (env) return env;
  return JSON.parse(readFileSync(join(dataDir(), "index.json"), "utf8")).asOf;
}
