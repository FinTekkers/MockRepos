// The route: its server load (two Position.Search calls, one per picked
// portfolio; searchPositions stubbed with the recorded answers) and the
// page rendered in jsdom (summary tiles, break table, filter, sort,
// matched rows collapsed).
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  Position,
  type QueryPositionRequestProtoT,
} from "../../../shared/ledger";
import { loadStore } from "../../../mock-services/src/store";
import { positionSearch } from "../../../mock-services/src/services";

const mocks = vi.hoisted(() => ({ searchPositions: vi.fn() }));
vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));

import { load } from "../routes/+page.server";
import Page from "../routes/+page.svelte";
import { readConfig, type ReconPage } from "$lib/server/recon-load";

const store = loadStore();
const config = readConfig();
const [TRADER, CUSTODIAN] = ["trader", "custodian"].map(
  (role) => config.portfolios.find((p) => p.role === role)!.name
);

/** searchPositions answering from the recorded data, as the mock does. */
function fromStore(request: QueryPositionRequestProtoT) {
  return Promise.resolve(
    positionSearch(store, request).flatMap((r) => r.getPositionsList().map((p) => new Position(p)))
  );
}

const portfolioOf = (request: QueryPositionRequestProtoT) =>
  request.getFilterFields()!.getFiltersList()[0].getStringValue();

async function loadFor(params: Record<string, string> = {}): Promise<ReconPage> {
  return load({ url: new URL(`http://127.0.0.1/?${new URLSearchParams(params)}`) });
}

afterEach(() => vi.clearAllMocks());

describe("server load", () => {
  test("defaults: the trader book against the custodian, latest recorded date, two searches", async () => {
    mocks.searchPositions.mockImplementation(fromStore);
    const data = await loadFor();
    expect(data.selection).toEqual({ trader: TRADER, custodian: CUSTODIAN, asOf: config.asOfs[0] });
    expect(mocks.searchPositions).toHaveBeenCalledTimes(2);
    expect(mocks.searchPositions.mock.calls.map(([r]) => portfolioOf(r))).toEqual([TRADER, CUSTODIAN]);
    if (!data.recon.ok) throw new Error(data.recon.message);
    expect(data.recon.data.summary.counts.QUANTITY_BREAK).toBe(1);
  });

  test("?asOf= and the portfolios come from the URL; the same book twice matches everything", async () => {
    mocks.searchPositions.mockImplementation(fromStore);
    const data = await loadFor({ trader: TRADER, custodian: TRADER, asOf: config.asOfs[1] });
    if (!data.recon.ok) throw new Error(data.recon.message);
    const { counts } = data.recon.data.summary;
    expect(counts.MATCHED).toBe(data.recon.data.rows.length);
    expect(data.recon.data.summary.totalAbsMarketValueDiff).toBe("0");
  });

  test("an unknown portfolio is a message, with no search", async () => {
    const data = await loadFor({ trader: "Nope" });
    expect(data.recon).toEqual({ ok: false, message: "Unknown portfolio: pick one from the list." });
    expect(mocks.searchPositions).not.toHaveBeenCalled();
  });

  test("a failed search makes the recon unavailable, naming the date", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    mocks.searchPositions.mockRejectedValue(new Error("14 UNAVAILABLE"));
    const data = await loadFor();
    expect(data.recon).toEqual({
      ok: false,
      message: `Unavailable for ${config.asOfs[0]}: the positions could not be loaded.`,
    });
  });
});

describe("page", () => {
  async function renderPage() {
    mocks.searchPositions.mockImplementation(fromStore);
    const data = await loadFor();
    render(Page, { data });
    return data;
  }
  const bodyRows = () => within(screen.getAllByRole("table")[0]).getAllByRole("row").slice(1);

  test("pickers, summary tiles and the breaks; matched rows collapsed", async () => {
    const data = await renderPage();
    if (!data.recon.ok) throw new Error();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Position reconciliation");
    expect(screen.getByLabelText("Trader portfolio")).toHaveValue(TRADER);
    expect(screen.getByLabelText("Custodian portfolio")).toHaveValue(CUSTODIAN);
    expect(screen.getByLabelText("As of")).toHaveValue(config.asOfs[0]);
    const tile = (c: string) => document.querySelector(`[data-category="${c}"] .figure`)?.textContent;
    expect(tile("QUANTITY_BREAK")).toBe("1");
    expect(tile("MISSING_AT_TRADER")).toBe("2");
    const breaks = data.recon.data.rows.filter((r) => r.category !== "MATCHED").length;
    expect(bodyRows()).toHaveLength(breaks);
    // Largest |MV diff| first by default.
    const largest = [...data.recon.data.rows].sort(
      (a, b) => Math.abs(Number(b.marketValueDiff ?? 0)) - Math.abs(Number(a.marketValueDiff ?? 0))
    )[0];
    expect(bodyRows()[0]).toHaveTextContent(largest.key.replace("CUSIP ", ""));

    const matched = data.recon.data.summary.counts.MATCHED;
    await fireEvent.click(screen.getByRole("button", { name: `Show ${matched} matched` }));
    expect(bodyRows()).toHaveLength(data.recon.data.rows.length);
    expect(screen.getByText("Within tolerance")).toBeInTheDocument();
  });

  test("the category filter and the sort", async () => {
    await renderPage();
    await fireEvent.change(screen.getByLabelText("Category"), { target: { value: "PRICE_BREAK" } });
    expect(bodyRows()).toHaveLength(1);
    expect(bodyRows()[0]).toHaveAttribute("data-category", "PRICE_BREAK");

    await fireEvent.change(screen.getByLabelText("Category"), { target: { value: "BREAKS" } });
    await fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "category" } });
    await fireEvent.click(screen.getByRole("button", { name: "Sort direction" }));
    expect(bodyRows().map((r) => r.getAttribute("data-category"))).toEqual([
      "MISSING_AT_CUSTODIAN",
      "MISSING_AT_TRADER",
      "MISSING_AT_TRADER",
      "QUANTITY_BREAK",
      "PRICE_BREAK",
    ]);
  });

  test("an unavailable recon shows its message and no table", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    mocks.searchPositions.mockRejectedValue(new Error("down"));
    render(Page, { data: await loadFor() });
    expect(screen.getByText(/the positions could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
