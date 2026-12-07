/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json). FinTekkers has no loan or mortgage model yet, so only
 * the day-count helpers are used: DayCountConventionProto (the enum the
 * bond models use) and dayCount() from the day_count wrapper, which counts
 * days between two luxon DateTimes under a convention (30/360 US bond basis,
 * or actual days for ACT/360 and ACT/365 Fixed). Interest amounts are then
 * computed in decimal.js (src/money.ts), not with the package's float
 * yearFraction().
 *
 * Why require(): the package is CommonJS and its generated *_pb.js files
 * export through goog.object.extend, which ESM named imports cannot see.
 * Deep paths keep the package's index.js (which logs "Done" and loads the
 * gRPC services) out of the process. Same pattern as sigma-moves.
 *
 * The types are written out here rather than taken from the package: it
 * ships .ts sources next to its .d.ts files, and tsc would otherwise
 * type-check those sources.
 */
import { createRequire } from "node:module";
import type { DateTime } from "luxon";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";

/** DayCountConventionProto values (fintekkers/models/security/day_count_convention.proto). */
export interface DayCountConventions {
  UNKNOWN_DAY_COUNT: number;
  ACT_ACT_ICMA: number;
  THIRTY_360_US: number;
  ACT_360: number;
  ACT_365_FIXED: number;
}

export const { DayCountConventionProto } = require(
  `${LM}/fintekkers/models/security/day_count_convention_pb.js`
) as { DayCountConventionProto: DayCountConventions };

/**
 * Days from start (excluded) to end (included) under the convention.
 * Throws (ModelValidationError) for UNKNOWN_DAY_COUNT, an invalid date or
 * start > end.
 */
export const { dayCount } = require(`${LM}/wrappers/models/security/day_count.js`) as {
  dayCount(convention: number, start: DateTime, end: DateTime): number;
};
