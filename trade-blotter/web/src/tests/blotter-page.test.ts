// The page (+page.svelte) renders what its server load and action return,
// in jsdom: the form with its settle-date default, field errors, the
// ledger's refusal, the blotter and the positions, and the unavailable
// state.
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import Page from "../routes/+page.svelte";
import type { BlotterPageData, BookResult } from "$lib/server/blotter-page";
import { positionRows, totalMarketValue, type UniverseSecurity } from "$lib/blotter/trade";

const universe: UniverseSecurity[] = [
  { securityId: "n", identifier: "91282CRU7", productType: "TREASURY_NOTE", label: "UST 4.625% 2028-10-31", lastPrice: "100.03125", lastPriceDate: "2026-11-25" },
  { securityId: "s", identifier: "SPY", productType: "ETF", label: "SPDR S&P 500 ETF Trust", lastPrice: "728.080017", lastPriceDate: "2026-12-04" },
  { securityId: "e", identifier: "EUR/USD", productType: "FX_SPOT", label: "EUR/USD FX Spot Rate", lastPrice: "1.1193", lastPriceDate: "2026-10-09" },
];
const positions = positionRows([{ securityId: "n", quantity: "1500000" }, { securityId: "s", quantity: "0" }], universe);
const data: BlotterPageData = {
  ok: true,
  today: "2026-12-04",
  portfolio: { id: "p1", name: "Test Portfolio 2" },
  portfolios: [{ id: "p1", name: "Test Portfolio 2" }],
  universe,
  blotter: [
    { id: "t2", bookedAt: "2026-12-04T15:01:00.000Z", side: "SELL", identifier: "91282CRU7", label: "UST", quantity: "500000", price: "100.1", notional: 500500, tradeDate: "2026-12-04", settleDate: "2026-12-07" },
    { id: "t1", bookedAt: "2026-12-04T15:00:00.000Z", side: "BUY", identifier: "91282CRU7", label: "UST", quantity: "2000000", price: "100.05", notional: 2001000, tradeDate: "2026-12-04", settleDate: "2026-12-07" },
  ],
  positions,
  totalMarketValue: totalMarketValue(positions),
};

describe("trade blotter page", () => {
  test("the settle date follows the product's convention until edited", async () => {
    render(Page, { data });
    const security = screen.getByRole("combobox", { name: /Security/ });
    const settle = screen.getByLabelText(/Settle date/) as HTMLInputElement;
    await fireEvent.input(security, { target: { value: "EUR/USD" } });
    expect(settle.value).toBe("2026-12-08"); // Fri 4 Dec, T+2
    expect(screen.getByText("regular way T+2")).toBeInTheDocument();
    await fireEvent.input(security, { target: { value: "SPY" } });
    expect(settle.value).toBe("2026-12-07"); // T+1
    await fireEvent.input(settle, { target: { value: "2026-12-09" } });
    await fireEvent.input(security, { target: { value: "91282CRU7" } });
    expect(settle.value).toBe("2026-12-09"); // edited: kept
  });

  test("blotter newest first; positions with market value, flat rows marked, and a total", () => {
    const { container } = render(Page, { data });
    expect([...container.querySelectorAll("tr[data-id]")].map((r) => r.getAttribute("data-id"))).toEqual(["t2", "t1"]);
    const note = container.querySelector('tr[data-security="91282CRU7"]')!;
    expect(note.textContent).toContain("1,500,000");
    expect(note.textContent).toContain("$1,500,469");
    expect(container.querySelector('tr[data-security="SPY"]')!.textContent).toContain("0 (flat)");
    expect(screen.getAllByText("$1,500,469")).toHaveLength(3); // row, total, header tile
  });

  test("field errors show beside their fields and the entry is kept", () => {
    const form: BookResult = {
      values: { portfolioId: "p1", identifier: "SPY", side: "BUY", quantity: "-1", price: "900", tradeDate: "2026-12-04", settleDate: "" },
      errors: { quantity: "Quantity must be positive.", price: "Price 900 is 23.6% from the last price 728.080017 (2026-12-04); allowed 655.272015 to 800.888019." },
    };
    render(Page, { data, form });
    const qty = screen.getByLabelText(/Quantity/) as HTMLInputElement;
    expect(qty.value).toBe("-1");
    expect(qty).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Quantity must be positive.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Not booked");
  });

  test("a ledger refusal and a booking are reported", () => {
    const rejected: BookResult = {
      values: { portfolioId: "p1", identifier: "SPY", side: "SELL", quantity: "10", price: "728", tradeDate: "2026-12-04", settleDate: "" },
      rejected: { code: "FAILED_PRECONDITION", details: "A sell transaction was created but there are no tax lots to reduce." },
    };
    const { unmount } = render(Page, { data, form: rejected });
    expect(screen.getByRole("alert")).toHaveTextContent("REJECTED by the ledger (FAILED_PRECONDITION)");
    unmount();
    const booked: BookResult = {
      values: rejected.values,
      booked: { ...data.blotter[1], settleDefaulted: true },
    };
    render(Page, { data, form: booked });
    expect(screen.getByRole("status")).toHaveTextContent("BOOKED BUY 2,000,000 91282CRU7 at 100.05, trade 2026-12-04, settle 2026-12-07 (default): $2,001,000.");
  });

  test("the unavailable state says why", () => {
    render(Page, { data: { ok: false, error: "The blotter is unavailable: connect ECONNREFUSED" } });
    expect(screen.getByRole("alert")).toHaveTextContent("ECONNREFUSED");
    expect(within(document.body).queryByRole("button")).toBeNull();
  });
});
