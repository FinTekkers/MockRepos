/**
 * MockRepos credit-spread: copied from yield-curve/web/src/lib/curve/ unchanged.
 *
 * Which securities build the curve: "on-the-run-ish" benchmarks.
 *
 * - Notes and bonds: for each auction tenor (2, 3, 5, 7, 10, 20, 30 years),
 *   the most recently issued security of that original term (maturity −
 *   issue date, within 9 months of the tenor), issued on or before the
 *   curve date.
 * - Bills: for each target maturity (1, 2, 3, 4 and 6 months, 1 year), the
 *   bill whose days to maturity are closest to the target. FinTekkers'
 *   FedInvest feed lists 17-, 26- and 52-week bills but no 4-, 8- or
 *   13-week ones, so the short end comes from older bills.
 * - Skipped: securities maturing on or before the curve date, and
 *   FedInvest's placeholder for a brand-new listing, a price of exactly
 *   100 within 14 days of issue (seen on the new 3y, 10y and 30y on
 *   18 Nov 2026 and the new 17- and 26-week bills on 25 Nov 2026).
 *
 * Extend here: true on-the-run flags from auction data, when-issued
 * securities, or excluding cheapest-to-deliver and special-repo issues.
 */
import { daysBetween } from "./dates";
import type { Quote, Treasury } from "./types";

export const COUPON_TENORS = [2, 3, 5, 7, 10, 20, 30] as const;
export const BILL_TARGETS = [
  { label: "1M", days: 30 },
  { label: "2M", days: 61 },
  { label: "3M", days: 91 },
  { label: "4M", days: 122 },
  { label: "6M", days: 182 },
  { label: "1Y", days: 364 },
] as const;

export interface Priced {
  security: Treasury;
  price: number;
}

export interface Selected extends Priced {
  /** "1M" … "1Y" for bills, "2Y" … "30Y" for notes and bonds. */
  label: string;
}

/** FedInvest's placeholder for a security it has only just listed. */
export function isPlaceholder(t: Treasury, price: number, date: string): boolean {
  return price === 100 && daysBetween(t.issueDate, date) <= 14;
}

/** Original term in years (maturity − issue date). */
export const originalTerm = (t: Treasury) => daysBetween(t.issueDate, t.maturityDate) / 365.25;

/**
 * The securities with a usable price on `date`: priced, alive, issued, not
 * a placeholder. One quote per security (the first, if listed twice).
 */
export function pricedOn(securities: readonly Treasury[], quotes: readonly Quote[], date: string): Priced[] {
  const byUuid = new Map(securities.map((s) => [s.uuid, s]));
  const seen = new Set<string>();
  const out: Priced[] = [];
  for (const q of quotes) {
    const security = byUuid.get(q.uuid);
    if (!security || seen.has(q.uuid)) continue;
    seen.add(q.uuid);
    if (daysBetween(date, security.maturityDate) <= 0) continue;
    if (daysBetween(security.issueDate, date) < 0) continue;
    if (!(q.price > 0) || isPlaceholder(security, q.price, date)) continue;
    out.push({ security, price: q.price });
  }
  return out.sort((a, b) => a.security.maturityDate.localeCompare(b.security.maturityDate));
}

/** The benchmarks for `date`, shortest first. */
export function selectBenchmarks(priced: readonly Priced[], date: string): Selected[] {
  const out: Selected[] = [];
  const used = new Set<string>();
  const bills = priced.filter((p) => p.security.kind === "bill");
  for (const target of BILL_TARGETS) {
    let best: Priced | undefined;
    let gap = Infinity;
    for (const p of bills) {
      if (used.has(p.security.uuid)) continue;
      const g = Math.abs(daysBetween(date, p.security.maturityDate) - target.days);
      if (g < gap) [best, gap] = [p, g];
    }
    if (best) {
      used.add(best.security.uuid);
      out.push({ ...best, label: target.label });
    }
  }
  for (const tenor of COUPON_TENORS) {
    const candidates = priced.filter(
      (p) => p.security.kind !== "bill" && Math.abs(originalTerm(p.security) - tenor) <= 0.75
    );
    candidates.sort(
      (a, b) =>
        b.security.issueDate.localeCompare(a.security.issueDate) ||
        b.security.maturityDate.localeCompare(a.security.maturityDate)
    );
    if (candidates[0]) out.push({ ...candidates[0], label: `${tenor}Y` });
  }
  return out.sort((a, b) => a.security.maturityDate.localeCompare(b.security.maturityDate));
}
