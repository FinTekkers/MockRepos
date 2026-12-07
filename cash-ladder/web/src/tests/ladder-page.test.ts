// The page rendered in jsdom from a small hand-built load result.
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import Page from "../routes/+page.svelte";
import type { LadderPageData } from "$lib/server/ladder-page";
import { monthlyLadder, largestMonths, totals, type CashFlow } from "$lib/ladder/cashflows";

const flows: CashFlow[] = [
  { date: "2026-12-15", month: "2026-12", cusip: "912828AAA", productType: "TREASURY_NOTE", kind: "COUPON", amount: 2e9 },
  { date: "2026-12-31", month: "2026-12", cusip: "912797BBB", productType: "TBILL", kind: "PRINCIPAL", amount: 50e9 },
  { date: "2027-01-15", month: "2027-01", cusip: "912828CCC", productType: "TIPS", kind: "COUPON", amount: 1e9 },
];
const rows = monthlyLadder(flows, ["2026-12", "2027-01", "2027-02"]);
const data: LadderPageData = {
  ok: true,
  asOf: "2026-12-02",
  portfolio: "Federal Reserve SOMA Holdings",
  positions: 3,
  until: "2027-02-28",
  rows,
  totals: totals(rows),
  largest: largestMonths(rows, 2),
  excluded: [
    { cusip: "91282CMJ7", productType: "TREASURY_FRN", maturity: "2027-01-31", face: 4.5e9, reason: "floating-rate interest not projected; principal included", principalIncluded: true },
  ],
  month: "2026-12",
  monthFlows: flows.slice(0, 2).reverse(),
};

describe("page", () => {
  test("header: totals and the as-of date", () => {
    const { container } = render(Page, { data });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("SOMA cash-flow ladder");
    expect(screen.getByText(/as of 2026-12-02/)).toBeInTheDocument();
    const header = within(container.querySelector("header dl") as HTMLElement);
    expect(header.getByText("$53.00B")).toBeInTheDocument();
    expect(header.getByText("$3.00B")).toBeInTheDocument();
  });

  test("chart: one linked bar per month, the selected one marked", () => {
    const { container } = render(Page, { data });
    const bars = container.querySelectorAll("svg a[data-month]");
    expect(bars).toHaveLength(3);
    expect(bars[0].getAttribute("href")).toBe("?month=2026-12");
    expect(bars[0].classList.contains("selected")).toBe(true);
    expect(bars[0].querySelector("title")!.textContent).toContain("Dec 2026: $52.00B");
    // Empty month: no bar segments.
    expect(bars[2].querySelectorAll("rect.principal, rect.coupon")).toHaveLength(0);
  });

  test("drill-down: the selected month's flows, largest first", () => {
    render(Page, { data });
    const card = screen.getByRole("heading", { name: "Dec 2026" }).closest("section")!;
    const cells = within(card).getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(cells[0]).toContain("912797BBB");
    expect(cells[0]).toContain("$50.00B");
    expect(cells[1]).toContain("Coupon");
  });

  test("monthly table and the not-projected list", () => {
    render(Page, { data });
    const ladder = screen.getByRole("heading", { name: "Monthly ladder" }).closest("section")!;
    expect(within(ladder).getAllByRole("row")).toHaveLength(4);
    expect(within(ladder).getByRole("link", { name: "Jan 2027" })).toHaveAttribute("href", "?month=2027-01");
    expect(screen.getByText(/floating-rate interest not projected/)).toBeInTheDocument();
  });

  test("an error load shows the error only", () => {
    render(Page, { data: { ok: false, error: "The holdings for 2026-11-25 could not be loaded: boom" } });
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
    expect(screen.queryByText("Monthly ladder")).toBeNull();
  });
});
