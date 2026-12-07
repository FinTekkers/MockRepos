// A small hand-made book and limits for the pure-function tests: three
// positions, round numbers.
import type { BookRow } from "$lib/risk/book";
import type { LimitsConfig } from "$lib/risk/limits";

function row(cusip: string, productType: string, quantity: number, mv: number, md: number, dv01: number): BookRow {
  return {
    securityId: `id-${cusip}`,
    cusip,
    productType,
    issuer: "US Government",
    maturity: "2035-01-01",
    quantity,
    price: 100,
    marketValue: mv,
    modifiedDuration: md,
    dv01,
    raw: { quantity: String(quantity) },
  };
}

// DV01s: 500 + 300 + 100 = 900; MV 1,000,000 total (bonds 50%, notes 40%, bills 10%).
export const ROWS: BookRow[] = [
  row("BOND1", "TREASURY_BOND", 500_000, 500_000, 10, 500),
  row("NOTE1", "TREASURY_NOTE", 400_000, 400_000, 7.5, 300),
  row("BILL1", "TBILL", 100_000, 100_000, 10, 100),
];

export const UNVALUED: BookRow = {
  ...row("TIPS1", "TIPS", 50_000, 0, 0, 0),
  marketValue: null,
  modifiedDuration: null,
  dv01: null,
  unvalued: "no price within 7 days",
};

export const LIMITS: LimitsConfig = {
  warnAt: 0.8,
  limits: [
    { id: "total", label: "Portfolio DV01", kind: "TOTAL_DV01", max: 1000 }, // 900 → WARN
    { id: "per-sec", label: "DV01 per security", kind: "SECURITY_DV01", max: 400 }, // BOND1 500 → BREACH
    { id: "conc", label: "Concentration by product type", kind: "CONCENTRATION", by: "productType", max: 60 }, // 50% → WARN
    { id: "dur", label: "Modified duration", kind: "MODIFIED_DURATION", max: 12 }, // 9 → OK
  ],
};
