/** Display formatting for the tracker. */

const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

/** $1,234,567 */
export const usd = (x: number) => usd0.format(x);
/** $1,234.56: penalties are small. */
export const usdCents = (x: number) => usd2.format(x);
export const qty = (x: number) => num.format(x);

export const ASSET_LABELS: Record<string, string> = {
  GOVT_BOND: "Government bond",
  CORP_BOND: "Corporate bond",
  EQUITY: "Equity / ETF",
};
