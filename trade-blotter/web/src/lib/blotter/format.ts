/** Display formatting for the blotter's tables. */

const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const qtyFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

/** $1,234,567 (whole dollars); "–" for null. */
export const usd = (x: number | null) => (x === null ? "–" : usdFmt.format(x));

/** 1,000,000 or 1,250.5; "–" for null. */
export const qty = (x: number | string | null) => (x === null || x === "" ? "–" : qtyFmt.format(Number(x)));

const LABELS: Record<string, string> = {
  TREASURY_NOTE: "Treasury note",
  TREASURY_BOND: "Treasury bond",
  TBILL: "Treasury bill",
  ETF: "ETF",
  FX_SPOT: "FX spot",
};

export const productLabel = (t: string) => LABELS[t] ?? t;

/** What the quantity counts, for the form's hint. */
export function quantityUnit(productType: string): string {
  if (productType.startsWith("TREASURY") || productType === "TBILL") return "face amount (USD)";
  if (productType === "FX_SPOT") return "base currency amount";
  return "shares";
}
