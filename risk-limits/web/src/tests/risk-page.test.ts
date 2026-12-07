// The page (+page.svelte) renders what its server load and action return,
// in jsdom: the limits table with breached rows red and warned rows amber,
// the positions with their DV01, the trade outcome with its reasons, the
// alert log, and the unavailable state.
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import Page from "../routes/+page.svelte";
import { monitor } from "$lib/risk/limits";
import { checkTrade } from "$lib/risk/safeguard";
import { summarize, type RiskPageData, type TradeResult } from "$lib/server/risk-page";
import { LIMITS, ROWS, UNVALUED } from "./fixtures/book";

const rows = [...ROWS, UNVALUED];
const data: RiskPageData = {
  ok: true,
  book: { asOf: "2026-12-02", portfolio: "Test Fund", selection: "Three test positions", rows },
  summary: summarize(rows),
  limits: monitor(rows, LIMITS),
  warnAt: LIMITS.warnAt,
  alerts: [
    {
      at: "2026-12-02T15:00:00.000Z",
      kind: "LIMIT_BREACHED",
      limitId: "per-sec",
      subject: "BOND1",
      reason: "DV01 per security (BOND1): 500 vs max 400 (125.0%)",
    },
  ],
};

const limitsTable = () => within(screen.getByRole("region", { name: "Limits" }));

describe("risk limits page", () => {
  test("limits: one row each, status and utilisation, breach red and warn amber", () => {
    const { container } = render(Page, { data });
    const rows = container.querySelectorAll("tr[data-limit]");
    expect([...rows].map((r) => [r.getAttribute("data-limit"), r.getAttribute("data-status"), ["ok", "warn", "breach"].find((c) => r.classList.contains(c))])).toEqual([
      ["total", "WARN", "warn"],
      ["per-sec", "BREACH", "breach"],
      ["conc", "WARN", "warn"],
      ["dur", "OK", "ok"],
    ]);
    const perSec = limitsTable().getByText("DV01 per security").closest("tr")!;
    expect(within(perSec as HTMLElement).getByText("125.0%")).toBeInTheDocument();
    expect(within(perSec as HTMLElement).getByText("BOND1")).toBeInTheDocument();
    expect(screen.getByText("1 breach, 2 warn")).toBeInTheDocument();
  });

  test("positions: DV01 per row, largest first; the breaching security red; unvalued says why", () => {
    const { container } = render(Page, { data });
    const cusips = [...container.querySelectorAll("tr[data-cusip]")].map((r) => r.getAttribute("data-cusip"));
    expect(cusips).toEqual(["BOND1", "NOTE1", "BILL1", "TIPS1"]);
    expect(container.querySelector('tr[data-cusip="BOND1"]')!.classList.contains("breach")).toBe(true);
    expect(container.querySelector('tr[data-cusip="NOTE1"]')!.classList.contains("ok")).toBe(true);
    expect(container.querySelector('tr[data-cusip="BOND1"]')!.textContent).toContain("$500");
    expect(screen.getByText("Unvalued: no price within 7 days")).toBeInTheDocument();
  });

  test("the trade form lists only valued securities", () => {
    render(Page, { data });
    const select = screen.getByRole("combobox", { name: "Security" }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(["id-BILL1", "id-BOND1", "id-NOTE1"]);
  });

  test("a rejected trade shows REJECTED, its reasons and the limits after it", () => {
    const trade = { securityId: "id-NOTE1", side: "BUY" as const, quantity: 200_000 };
    const d = checkTrade(rows, LIMITS, trade);
    const form: TradeResult = {
      values: { securityId: "id-NOTE1", side: "BUY", quantity: "200000" },
      decision: { accepted: false, reasons: d.reasons, cusip: "NOTE1", side: "BUY", quantity: 200_000, after: d.after },
    };
    render(Page, { data, form });
    const outcome = screen.getByRole("status");
    expect(outcome).toHaveTextContent("REJECTED");
    expect(within(outcome).getAllByRole("listitem").map((li) => li.textContent)).toEqual(d.reasons);
    expect(screen.getByRole("region", { name: "Limits after the trade" })).toBeInTheDocument();
  });

  test("an accepted trade shows ACCEPTED; bad input shows the error", () => {
    const d = checkTrade(rows, LIMITS, { securityId: "id-BILL1", side: "BUY", quantity: 1 });
    const { unmount } = render(Page, {
      data,
      form: {
        values: { securityId: "id-BILL1", side: "BUY", quantity: "1" },
        decision: { accepted: true, reasons: [], cusip: "BILL1", side: "BUY", quantity: 1, after: d.after },
      },
    });
    expect(screen.getByRole("status")).toHaveTextContent("ACCEPTED");
    unmount();
    render(Page, { data, form: { values: { securityId: "", side: "", quantity: "" }, error: "Pick a security from the book." } });
    expect(screen.getByRole("alert")).toHaveTextContent("Pick a security from the book.");
  });

  test("the alert log lists the alerts", () => {
    render(Page, { data });
    const log = within(screen.getByRole("region", { name: "Alert log" }));
    expect(log.getByText("LIMIT_BREACHED")).toBeInTheDocument();
    expect(log.getByText(/BOND1\): 500 vs max 400/)).toBeInTheDocument();
  });

  test("unavailable: the error, no tables, the alert log still shown", () => {
    render(Page, { data: { ok: false, asOf: "2026-12-02", error: "The book for 2026-12-02 is unavailable: down", alerts: [] } });
    expect(screen.getByRole("alert")).toHaveTextContent("unavailable: down");
    expect(screen.queryByRole("region", { name: "Limits" })).toBeNull();
    expect(screen.getByText("No alerts.")).toBeInTheDocument();
  });
});
