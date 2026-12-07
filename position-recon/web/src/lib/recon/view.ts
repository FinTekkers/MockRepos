/**
 * What the break table shows: the category filter, the sort and the
 * number formats. Plain functions over ReconRow[], used by
 * components/ReconTable.svelte and tested in web/src/tests/recon-view.test.ts.
 *
 * Extend here: a new column needs a SortKey and a case in sortValue.
 */
import Decimal from "decimal.js";
import type { Category, ReconRow } from "./reconcile";

/** "BREAKS" is every category but MATCHED; "ALL" is everything. */
export type CategoryFilter = Category | "BREAKS" | "ALL";
export type SortKey = "security" | "category" | "quantityDiff" | "marketValueDiff";
export type SortDir = "asc" | "desc";

export const CATEGORY_LABELS: Record<Category, string> = {
  MISSING_AT_CUSTODIAN: "Missing at custodian",
  MISSING_AT_TRADER: "Missing at trader",
  QUANTITY_BREAK: "Quantity break",
  PRICE_BREAK: "Price break",
  MATCHED: "Matched",
};

export const SORT_LABELS: Record<SortKey, string> = {
  marketValueDiff: "MV difference",
  quantityDiff: "Quantity difference",
  category: "Category",
  security: "Security",
};

const CATEGORY_ORDER: Category[] = [
  "MISSING_AT_CUSTODIAN",
  "MISSING_AT_TRADER",
  "QUANTITY_BREAK",
  "PRICE_BREAK",
  "MATCHED",
];

/**
 * The rows the table shows. MATCHED rows are collapsed by default: they
 * appear only when `showMatched` is on, or when the filter is MATCHED or
 * ALL.
 */
export function filterRows(
  rows: ReconRow[],
  filter: CategoryFilter,
  showMatched = false
): ReconRow[] {
  return rows.filter((r) => {
    if (filter === "BREAKS") return r.category !== "MATCHED" || showMatched;
    if (filter === "ALL") return true;
    return r.category === filter;
  });
}

const absOrNull = (s: string | null) => (s === null ? null : new Decimal(s).abs());

function compare(a: ReconRow, b: ReconRow, key: SortKey): number {
  switch (key) {
    case "security":
      return a.key.localeCompare(b.key);
    case "category":
      return CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
    case "quantityDiff":
    case "marketValueDiff": {
      const x = absOrNull(a[key]);
      const y = absOrNull(b[key]);
      if (x === null && y === null) return 0;
      if (x === null) return -1;
      if (y === null) return 1;
      return x.comparedTo(y);
    }
  }
}

/** Sorted copy; ties fall back to the security key so the order is stable.
 * Differences sort by absolute size; rows with none sort as smallest. */
export function sortRows(rows: ReconRow[], key: SortKey, dir: SortDir): ReconRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort(
    (a, b) => sign * compare(a, b, key) || a.key.localeCompare(b.key)
  );
}

/** Grouped integer or fixed-decimal string, "—" for null. */
export function fmt(value: string | null, dp = 0): string {
  if (value === null) return "—";
  const d = new Decimal(value).toDecimalPlaces(dp);
  const [int, frac] = d.abs().toFixed(dp).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${d.isNeg() ? "−" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

/** Signed difference: "+1,234", "−5", "0", "—". */
export function fmtDiff(value: string | null, dp = 0): string {
  if (value === null) return "—";
  const d = new Decimal(value).toDecimalPlaces(dp);
  if (d.isZero()) return fmt("0", dp);
  return d.isPos() ? `+${fmt(value, dp)}` : fmt(value, dp);
}

/** $ millions with one decimal: "12,345.6". */
export function fmtMillions(value: string | null): string {
  if (value === null) return "—";
  return fmt(new Decimal(value).div(1e6).toString(), 1);
}
