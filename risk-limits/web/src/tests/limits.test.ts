// The monitor: utilisation and status per limit (web/src/lib/risk/limits.ts).
import { describe, expect, test } from "vitest";
import { checkLimit, exposures, monitor, statusOf, validateLimits, type LimitDef } from "$lib/risk/limits";
import { LIMITS, ROWS, UNVALUED } from "./fixtures/book";

const byId = (id: string) => LIMITS.limits.find((l) => l.id === id)!;

describe("statusOf", () => {
  test.each([
    [0, "OK"],
    [79.99, "OK"],
    [80, "WARN"],
    [99.99, "WARN"],
    [100, "WARN"], // at the limit is not over it
    [100.01, "BREACH"],
  ])("value %s of max 100, warn at 80%% → %s", (value, status) => {
    expect(statusOf(value, 100, 0.8)).toBe(status);
  });
});

describe("exposures", () => {
  test("TOTAL_DV01 is the absolute sum over the portfolio", () => {
    expect(exposures(byId("total"), ROWS)).toEqual([["Portfolio", 900]]);
    const short = ROWS.map((r) => ({ ...r, dv01: -r.dv01! }));
    expect(exposures(byId("total"), short)).toEqual([["Portfolio", 900]]);
  });

  test("SECURITY_DV01 is one subject per security", () => {
    expect(exposures(byId("per-sec"), ROWS)).toEqual([
      ["BOND1", 500],
      ["NOTE1", 300],
      ["BILL1", 100],
    ]);
  });

  test("CONCENTRATION is each group's percent of gross market value", () => {
    expect(Object.fromEntries(exposures(byId("conc"), ROWS))).toEqual({
      TREASURY_BOND: 50,
      TREASURY_NOTE: 40,
      TBILL: 10,
    });
    const byIssuer: LimitDef = { id: "iss", label: "Issuer", kind: "CONCENTRATION", by: "issuer", max: 50 };
    expect(exposures(byIssuer, ROWS)).toEqual([["US Government", 100]]);
  });

  test("MODIFIED_DURATION is market-value weighted", () => {
    // (500k×10 + 400k×7.5 + 100k×10) / 1M = 9
    expect(exposures(byId("dur"), ROWS)[0][1]).toBeCloseTo(9, 12);
  });

  test("unvalued rows are left out", () => {
    expect(exposures(byId("total"), [...ROWS, UNVALUED])).toEqual([["Portfolio", 900]]);
    expect(exposures(byId("per-sec"), [UNVALUED])).toEqual([]);
  });
});

describe("monitor", () => {
  test("utilisation and status of each limit, in the file's order", () => {
    const statuses = monitor(ROWS, LIMITS);
    expect(statuses.map((s) => [s.limit.id, s.status, s.worst.subject, s.worst.utilisation])).toEqual([
      ["total", "WARN", "Portfolio", 0.9],
      ["per-sec", "BREACH", "BOND1", 1.25],
      ["conc", "WARN", "TREASURY_BOND", 50 / 60],
      ["dur", "OK", "Portfolio", 0.75],
    ]);
  });

  test("checks are sorted worst first and each has its own status", () => {
    const perSec = checkLimit(byId("per-sec"), ROWS, 0.8);
    expect(perSec.checks.map((c) => [c.subject, c.status])).toEqual([
      ["BOND1", "BREACH"],
      ["NOTE1", "OK"], // 300 of 400: 75%, under the 80% warn level
      ["BILL1", "OK"],
    ]);
  });

  test("a limit's own warnAt overrides the file's", () => {
    const s = checkLimit({ ...byId("dur"), warnAt: 0.7 }, ROWS, 0.8);
    expect(s.status).toBe("WARN");
  });

  test("an empty book is OK everywhere", () => {
    expect(monitor([], LIMITS).map((s) => s.status)).toEqual(["OK", "OK", "OK", "OK"]);
  });
});

describe("validateLimits", () => {
  test("accepts the fixture and the project's data/limits.json", async () => {
    expect(validateLimits(LIMITS)).toBe(LIMITS);
    const { readLimits } = await import("$lib/server/data");
    expect(readLimits().limits.map((l) => l.kind)).toEqual([
      "TOTAL_DV01",
      "SECURITY_DV01",
      "CONCENTRATION",
      "MODIFIED_DURATION",
    ]);
  });

  test.each([
    [{ ...LIMITS, warnAt: 1.5 }, /warnAt/],
    [{ ...LIMITS, limits: [] }, /no limits/],
    [{ ...LIMITS, limits: [LIMITS.limits[0], LIMITS.limits[0]] }, /duplicate/],
    [{ ...LIMITS, limits: [{ ...LIMITS.limits[0], kind: "VEGA" }] }, /unknown kind/],
    [{ ...LIMITS, limits: [{ ...LIMITS.limits[0], max: 0 }] }, /positive max/],
    [{ ...LIMITS, limits: [{ ...LIMITS.limits[2], by: undefined }] }, /by to productType/],
  ])("rejects a bad file (%#)", (config, error) => {
    expect(() => validateLimits(config)).toThrow(error);
  });
});
