// The recorded data end to end (no socket): reconcile the trader book and
// the custodian view, as the mock serves them, for each recorded as-of
// date. The breaks found must be exactly data/expected-breaks.json: the
// seeded ones and the real timing differences scripts/record.ts listed.
// Every other security must match exactly.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { DATA_DIR, loadStore } from "../../../mock-services/src/store";
import { positionSearch } from "../../../mock-services/src/services";
import { readConfig, reconRequest, rowOf } from "$lib/server/recon-load";
import { reconcile } from "$lib/recon/reconcile";

const store = loadStore();
const config = readConfig();
const expected: Record<string, { key: string; category: string; hasDiff: boolean; custodianKeySource?: string }[]> =
  JSON.parse(readFileSync(join(DATA_DIR, "expected-breaks.json"), "utf8"));

function rowsFor(role: "trader" | "custodian", asOf: string) {
  const portfolio = config.portfolios.find((p) => p.role === role)!;
  return positionSearch(store, reconRequest(portfolio, asOf, config.maturityOnOrBefore).toProto())
    .flatMap((r) => r.getPositionsList())
    .map(rowOf);
}

describe.each(config.asOfs)("recorded %s", (asOf) => {
  const result = reconcile(rowsFor("trader", asOf), rowsFor("custodian", asOf), config.tolerance);

  test("the breaks and within-tolerance diffs are exactly the expected ones", () => {
    const found = result.rows
      .filter((r) => r.category !== "MATCHED" || r.hasDiff)
      .map((r) => ({ key: r.key, category: r.category }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const want = expected[asOf]
      .filter((e) => e.category !== "MATCHED" || e.hasDiff)
      .map(({ key, category }) => ({ key, category }))
      .sort((a, b) => a.key.localeCompare(b.key));
    expect(found).toEqual(want);
  });

  test("one of each seeded kind, plus the real timing break", () => {
    const c = result.summary.counts;
    expect(c.MISSING_AT_CUSTODIAN).toBe(1);
    expect(c.MISSING_AT_TRADER).toBe(2); // one seeded extra, one real timing difference
    expect(c.QUANTITY_BREAK).toBe(1);
    expect(c.PRICE_BREAK).toBe(1);
    expect(result.summary.matchedWithDiff).toBe(1);
  });

  test("the security the custodian reports by ISIN matches its CUSIP", () => {
    const isin = expected[asOf].find((e) => e.custodianKeySource === "ISIN")!;
    const row = result.rows.find((r) => r.key === isin.key)!;
    expect(row).toMatchObject({ category: "MATCHED", hasDiff: false });
    expect(row.custodian?.keySource).toBe("ISIN");
    expect(row.trader?.keySource).toBe("CUSIP");
  });
});
