/**
 * The project's data/ folder, as the server load reads it: the limits file
 * (data/limits.json) and the date the book is as of (data/index.json
 * `asOf`, the date the data was recorded for).
 *
 *   MOCK_DATA_DIR  the data folder (default: the project's data/)
 *   RISK_AS_OF     the book's date (default: index.json asOf; any other
 *                  date is not in the recording, so the book is unavailable)
 *   RISK_LIMITS    another limits file (default: <data>/limits.json)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateLimits, type LimitsConfig } from "../risk/limits";

export function dataDir(): string {
  return process.env.MOCK_DATA_DIR ?? fileURLToPath(new URL("../../../../data/", import.meta.url));
}

export function bookAsOf(): string {
  const env = process.env.RISK_AS_OF?.trim();
  if (env) return env;
  return JSON.parse(readFileSync(join(dataDir(), "index.json"), "utf8")).asOf;
}

/** The limits file, checked; read on every call so edits apply on reload. */
export function readLimits(file = process.env.RISK_LIMITS ?? join(dataDir(), "limits.json")): LimitsConfig {
  return validateLimits(JSON.parse(readFileSync(file, "utf8")));
}
