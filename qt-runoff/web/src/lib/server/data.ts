/**
 * The project's data/ folder, as the server load reads it: the as-of date
 * (data/index.json `asOf`, the H.4.1 week recorded) and the assumptions
 * (data/assumptions.json, validated, read on every load so an edit shows on
 * reload).
 *
 *   MOCK_DATA_DIR       the data folder (default: the project's data/)
 *   RUNOFF_AS_OF        another date (not in the recording, so the load
 *                       fails with the mock's INVALID_ARGUMENT)
 *   RUNOFF_ASSUMPTIONS  another assumptions file
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Assumptions {
  treasuryCap: {
    perMonth: number;
    label: string;
    basis: string;
    overrides: Record<string, number>;
    presets: { label: string; perMonth: number }[];
  };
  reinvestment: { billsShare: number; basis: string };
}

export function dataDir(): string {
  return process.env.MOCK_DATA_DIR ?? fileURLToPath(new URL("../../../../data/", import.meta.url));
}

export function runoffAsOf(): string {
  const env = process.env.RUNOFF_AS_OF?.trim();
  if (env) return env;
  return JSON.parse(readFileSync(join(dataDir(), "index.json"), "utf8")).asOf;
}

const isAmount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/** Checks an assumptions object; throws naming the first bad field. */
export function validateAssumptions(a: any): Assumptions {
  const cap = a?.treasuryCap;
  if (!isAmount(cap?.perMonth)) throw new Error("treasuryCap.perMonth must be a dollar amount ≥ 0");
  const overrides = cap.overrides ?? {};
  for (const [month, v] of Object.entries(overrides)) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error(`treasuryCap.overrides: "${month}" is not YYYY-MM`);
    if (!isAmount(v)) throw new Error(`treasuryCap.overrides.${month} must be a dollar amount ≥ 0`);
  }
  const presets = cap.presets ?? [];
  if (!Array.isArray(presets) || presets.some((p: any) => typeof p?.label !== "string" || !isAmount(p?.perMonth))) {
    throw new Error("treasuryCap.presets must be a list of { label, perMonth }");
  }
  const share = a?.reinvestment?.billsShare;
  if (!(typeof share === "number" && share >= 0 && share <= 1)) {
    throw new Error("reinvestment.billsShare must be between 0 and 1");
  }
  return {
    treasuryCap: { perMonth: cap.perMonth, label: String(cap.label ?? ""), basis: String(cap.basis ?? ""), overrides, presets },
    reinvestment: { billsShare: share, basis: String(a.reinvestment.basis ?? "") },
  };
}

export function readAssumptions(
  file = process.env.RUNOFF_ASSUMPTIONS ?? join(dataDir(), "assumptions.json")
): Assumptions {
  return validateAssumptions(JSON.parse(readFileSync(file, "utf8")));
}
