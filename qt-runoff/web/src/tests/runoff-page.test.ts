// The page rendered in jsdom from a small hand-built load result; the caps
// and the bills share are edited and the projection reruns in the page.
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import Page from "../routes/+page.svelte";
import type { RunoffPageData } from "$lib/server/runoff-page";
import { projectRunoff, type MaturityMonth } from "$lib/runoff/runoff";

const B = 1e9;
const maturities: MaturityMonth[] = [
  { month: "2026-12", bills: 30 * B, coupons: 20 * B, total: 50 * B, securities: [
    { cusip: "912797AAA", productType: "TBILL", maturity: "2026-12-10", face: 30 * B, couponRate: 0 },
    { cusip: "91282CBBB", productType: "TREASURY_NOTE", maturity: "2026-12-31", face: 20 * B, couponRate: 4.25 },
  ] },
  { month: "2027-01", bills: 0, coupons: 10 * B, total: 10 * B, securities: [
    { cusip: "91282CCCC", productType: "TIPS", maturity: "2027-01-15", face: 10 * B, couponRate: 0.375 },
  ] },
];
const start = { bills: 100 * B, coupons: 400 * B };
const data: RunoffPageData = {
  ok: true,
  asOf: "2026-12-02",
  portfolio: "Federal Reserve SOMA Holdings",
  positions: 3,
  start,
  maturities,
  assumptions: {
    treasuryCap: {
      perMonth: 0,
      label: "Fed Treasury redemption cap: $0 a month (runoff concluded)",
      basis: "Runoff concluded on 1 December 2025.",
      overrides: {},
      presets: [{ label: "$0", perMonth: 0 }, { label: "$25B", perMonth: 25 * B }],
    },
    reinvestment: { billsShare: 0.25, basis: "ILLUSTRATIVE" },
  },
  rows: projectRunoff(start, maturities, [0, 0], 0.25),
};

const dd = (testId: string) => screen.getByTestId(testId).textContent;

describe("page", () => {
  test("header and the labelled cap assumption", () => {
    render(Page, { data });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("SOMA QT runoff");
    expect(screen.getByText(/runoff concluded\)\./)).toBeInTheDocument();
    expect(dd("end")).toBe("$500.00B");
    expect(dd("runoff")).toBe("$0");
  });

  test("a preset applies to every month and reruns the projection", async () => {
    render(Page, { data });
    await fireEvent.click(screen.getByRole("button", { name: "$25B" }));
    // Dec: min(50, 25) = 25; Jan: min(10, 25) = 10.
    expect(dd("runoff")).toBe("$35.00B");
    expect(dd("end")).toBe("$465.00B");
    expect((screen.getByLabelText("Cap for Jan 2027, $B") as HTMLInputElement).value).toBe("25");
  });

  test("editing one month's cap changes that month only; reset restores the file's values", async () => {
    render(Page, { data });
    const dec = screen.getByLabelText("Cap for Dec 2026, $B") as HTMLInputElement;
    await fireEvent.change(dec, { target: { value: "40" } });
    expect(dd("runoff")).toBe("$40.00B");
    await fireEvent.click(screen.getByRole("button", { name: /Reset/ }));
    expect(dd("runoff")).toBe("$0");
  });

  test("the bills share moves the composition, not the total", async () => {
    const { container } = render(Page, { data });
    const title = () => container.querySelector('[data-point="2"] title')!.textContent;
    // Dec: 100 − 30 + 0.25 × 50 = 82.5; Jan: + 0.25 × 10 = 85.
    expect(title()).toContain("bills $85.00B");
    await fireEvent.input(screen.getByLabelText("Bills share of reinvestment, %"), { target: { value: "100" } });
    expect(title()).toContain("$500.00B");
    expect(title()).toContain("bills $130.00B");
  });

  test("chart has the start plus one point per month; Show lists a month's securities", async () => {
    const { container } = render(Page, { data });
    expect(container.querySelectorAll("svg [data-point]")).toHaveLength(3);
    const row = container.querySelector('tr[data-month="2026-12"]') as HTMLElement;
    await fireEvent.click(within(row).getByRole("button", { name: /Show 2/ }));
    expect(screen.getByText("912797AAA")).toBeInTheDocument();
    expect(screen.getByText("4.25%")).toBeInTheDocument();
  });

  test("an error load shows the error only", () => {
    render(Page, { data: { ok: false, error: "data/assumptions.json: bad" } });
    expect(screen.getByRole("alert")).toHaveTextContent("bad");
    expect(screen.queryByText("Month by month")).toBeNull();
  });
});
