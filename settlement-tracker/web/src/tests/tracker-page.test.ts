// The page (+page.svelte) rendered in jsdom from the real load: the
// synthetic label, the tiles, the ageing table, today's settlements and
// the trade list's filters.
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import Page from "../routes/+page.svelte";
import { loadTrackerPage } from "$lib/server/tracker-page";
import { usd } from "$lib/settlement/format";

const data = loadTrackerPage();
const list = () => within(screen.getByRole("region", { name: "Trades" }));

describe("settlement tracker page", () => {
  test("labels the data synthetic and the penalties illustrative", () => {
    render(Page, { data });
    expect(screen.getByText("SYNTHETIC DATA")).toBeInTheDocument();
    expect(screen.getByText("illustrative CSDR-style estimate")).toBeInTheDocument();
  });

  test("tiles show counts and values", () => {
    const { container } = render(Page, { data });
    const failing = container.querySelector('[data-tile="failing"]')!;
    expect(failing.textContent).toContain(String(data.summary.failing.count));
    expect(failing.textContent).toContain(usd(data.summary.failing.value));
    expect(failing.classList.contains("alert")).toBe(true);
  });

  test("ageing has the four buckets; today's table has only today's trades", () => {
    const { container } = render(Page, { data });
    expect([...container.querySelectorAll("tr[data-bucket]")].map((r) => r.getAttribute("data-bucket"))).toEqual([
      "1",
      "2–5",
      "6–10",
      ">10",
    ]);
    const today = within(screen.getByRole("region", { name: "Today's settlements" }));
    expect(today.getAllByRole("row")).toHaveLength(data.today.length + 1);
  });

  test("the trade list filters by status and by text", async () => {
    render(Page, { data });
    const rows = () => list().getAllByRole("row").slice(1);
    expect(rows()).toHaveLength(data.rows.length);
    await fireEvent.change(list().getByLabelText("Status"), { target: { value: "FAILED" } });
    expect(rows()).toHaveLength(data.summary.failing.count);
    expect(rows().every((r) => r.getAttribute("data-status") === "FAILED")).toBe(true);
    await fireEvent.change(list().getByLabelText("Status"), { target: { value: "ALL" } });
    await fireEvent.input(list().getByLabelText("Search"), { target: { value: "ST-0001" } });
    expect(rows().map((r) => r.getAttribute("data-trade"))).toEqual(["ST-0001"]);
    await fireEvent.input(list().getByLabelText("Search"), { target: { value: "zzz" } });
    expect(list().getByText("No trades match these filters.")).toBeInTheDocument();
  });
});
