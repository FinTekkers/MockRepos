// The page's server load: the default spot and rate from data/, copied from
// recorded FinTekkers data in var-calculator and fx-forwards.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, loadDefaults } from "$lib/server/defaults";
import { load } from "../routes/+page.server";

describe("loadDefaults", () => {
  test("spot = SPY's last recorded close, 728.080017 on 4 Dec 2026", () => {
    const d = loadDefaults();
    expect(d.spot).toMatchObject({ ticker: "SPY", asOf: "2026-12-04", price: 728.080017 });
    expect(d.spot.source).toMatch(/var-calculator\/data\/prices\/SPY\.jsonl/);
  });

  test("rate = the SOFR fixing of 4 Dec 2026, 3.91%, as 3.96409% continuous", () => {
    const d = loadDefaults();
    expect(d.sofr).toMatchObject({ asOf: "2026-12-04", percent: 3.91 });
    expect(d.sofr.continuous).toBeCloseTo(0.0396409, 7);
    expect(d.sofr.source).toMatch(/fx-forwards\/data\/prices\/SOFR\.jsonl/);
  });

  test("the copied lines keep their recorded proto bytes", () => {
    const raw = JSON.parse(readFileSync(join(DATA_DIR, "market-defaults.json"), "utf8"));
    for (const k of ["spot", "rate"]) expect(raw[k].line.proto).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(raw.note).toMatch(/illustrative/);
  });

  test("the route's load returns the defaults", () => {
    expect(load()).toEqual(loadDefaults());
  });
});
