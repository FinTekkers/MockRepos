/**
 * US-307: /free/soma's and /free's server loads
 * (src/routes/free/soma/+page.server.ts, src/routes/free/+page.server.ts).
 * Both read the server-held FT_HOMEPAGE_API_KEY when called, search the
 * ledger's SOMA positions through the broker for the Business date's H.4.1
 * week, and make every section unavailable, naming the week, when the
 * search fails, returns nothing or has no key. No figure from the old SOMA
 * mock ever renders. US-309: the week's search groups by IDENTIFIER too, for
 * Positions by CUSIP, which names the week whether or not it loaded.
 *
 * The position search is stubbed; the e2e spec covers the real backend.
 *
 * MockRepos: ui-service's test with the /free route's cases left out (only
 * /free/soma is copied) and the API key's tests removed (the mock needs no
 * key: "reads FT_HOMEPAGE_API_KEY when called", "the key is unset" and
 * /free's dataset id). Imports point at this layout and shared/ledger.ts.
 */
import {
  FieldProto,
  MeasureProto,
  Position,
  type QueryPositionRequestProto,
} from "../../../shared/ledger";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchPositions: vi.fn(),
  goto: vi.fn(),
}));

vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import type { Writable } from "svelte/store";
import { page } from "$app/stores";
import type { SomaPageWithHistory } from "$lib/free/soma";
import { load as loadSoma } from "../routes/+page.server";
import SomaPage from "../routes/+page.svelte";
import SomaWeekPicker from "../components/soma/SomaWeekPicker.svelte";
import {
  AS_OF,
  PRIOR_ROWS,
  ROWS,
  positionOf,
} from "./fixtures/soma-2026-10-14";
import {
  AS_OF as RECORDED_AS_OF,
  FINE_POSITIONS,
  PRIOR_POSITIONS,
} from "./fixtures/soma-2026-11-04";
import { SOMA_FIELDS, SOMA_POSITION_FIELDS } from "$lib/server/free-soma";


// A Thursday: the latest H.4.1 week is the day before.
const NOW = new Date("2026-11-05T15:00:00Z");
const LATEST_WEEK = "2026-11-04";

// The figures the old SOMA mock (src/lib/free/mock/soma.ts, deleted in
// US-307) showed, copied as literals so no test imports it.
const MOCK_FIGURES = [
  "$4.57T",
  "+$373.1B",
  "4,572.9",
  "4,199.8",
  "566.0",
  "3,618.0",
  "106.6",
  "2.9×",
  "$386.5B",
  "79.1%",
  "12.4%",
  "$106.9B",
  "$1,625.3B",
  "35.6%",
  "$1.03T",
];

const LOADS = [
  ["/free/soma", loadSoma, SomaPage],
] as const;

type Load = (event: { url: URL }) => Promise<SomaPageWithHistory>;

function call(load: Load, href: string): Promise<SomaPageWithHistory> {
  return load({ url: new URL(href, "http://localhost") });
}

function requests(): QueryPositionRequestProto[] {
  return mocks.searchPositions.mock.calls.map(([request]) => request);
}

/** The UTC date of a request's as_of. */
function asOfOf(request: QueryPositionRequestProto): string {
  const seconds = request.getAsOf()?.getTimestamp()?.getSeconds() ?? 0;
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function respond(rows = ROWS, prior = PRIOR_ROWS) {
  mocks.searchPositions.mockImplementation(
    async (request: QueryPositionRequestProto) =>
      (asOfOf(request) === AS_OF ? rows : prior).map(positionOf)
  );
}

/** Every section of a rendered page: its text. */
function sectionTexts(container: HTMLElement): string[] {
  const snapshot = container.querySelector(
    'section[aria-labelledby="snap-title"]'
  );
  const findings = container.querySelector("article.findings");
  const maturity = container.querySelector(
    'section[aria-labelledby="mat-title"]'
  );
  return [snapshot, findings, maturity].map((s) => s?.textContent ?? "");
}

/** Renders /free/soma's page (MockRepos: /free's dataset id is gone). */
function renderRoute(Page: typeof SomaPage, data: SomaPageWithHistory) {
  return render(Page, {
    props: { data },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.searchPositions.mockReset();
  mocks.goto.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each(LOADS)("%s server load", (route, load, Page) => {
  test("searches SOMA for IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE with DIRECTED_QUANTITY and INFLATION_COMPENSATION for the week, and PRODUCT_TYPE × MATURITY_DATE a year before", async () => {
    respond();
    const data = await call(load, `${route}?asOf=${AS_OF}`);
    expect(data.snapshot.ok).toBe(true);
    // US-317: the third is Holdings over time's (free-soma-history.test.ts).
    expect(requests()).toHaveLength(3);
    const [week, prior] = requests();
    expect(week.getFieldsList()).toEqual([
      FieldProto.IDENTIFIER,
      FieldProto.PRODUCT_TYPE,
      FieldProto.MATURITY_DATE,
    ]);
    expect(week.getFieldsList()).toEqual(SOMA_POSITION_FIELDS);
    expect(prior.getFieldsList()).toEqual([
      FieldProto.PRODUCT_TYPE,
      FieldProto.MATURITY_DATE,
    ]);
    expect(prior.getFieldsList()).toEqual(SOMA_FIELDS);
    expect(week.getMeasuresList()).toEqual([
      MeasureProto.DIRECTED_QUANTITY,
      MeasureProto.INFLATION_COMPENSATION,
    ]);
    const filters = week.getFilterFields()?.getFiltersList() ?? [];
    expect(
      filters
        .find((f) => f.getField() === FieldProto.PORTFOLIO_NAME)
        ?.getStringValue()
    ).toBe("Federal Reserve SOMA Holdings");
    const tradeDate = filters.find(
      (f) => f.getField() === FieldProto.TRADE_DATE
    );
    const date = Position.unpackField(tradeDate as never);
    expect([date.getYear(), date.getMonth(), date.getDay()]).toEqual([
      2026, 10, 14,
    ]);
    expect(asOfOf(week)).toBe(AS_OF);
    expect(asOfOf(prior)).toBe("2025-10-15");
  });

  test.each([
    [
      "the broker call rejects",
      () =>
        mocks.searchPositions.mockRejectedValue(new Error("14 UNAVAILABLE")),
    ],
  ])(
    "metric 2: when %s, every section says unavailable for the week, with no mock figure",
    async (_name, arrange) => {
      arrange();
      const data = await call(load, `${route}?asOf=${AS_OF}`);
      expect([data.snapshot.ok, data.findings.ok, data.maturity.ok]).toEqual([
        false,
        false,
        false,
      ]);

      const { container } = renderRoute(Page, data);
      for (const text of sectionTexts(container)) {
        expect(text).toMatch(/Unavailable for Oct 14, 2026/);
      }
      const html = container.innerHTML;
      expect(MOCK_FIGURES.filter((f) => html.includes(f))).toEqual([]);
    }
  );

  test("metric 2: an empty result is unavailable, never $0, 0.0% or NaN", async () => {
    mocks.searchPositions.mockResolvedValue([]);
    const data = await call(load, `${route}?asOf=${AS_OF}`);
    const { container } = renderRoute(Page, data);
    for (const text of sectionTexts(container)) {
      expect(text).toMatch(/Unavailable for Oct 14, 2026/);
    }
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\$0\b|0\.0%|NaN/);
  });

  test("metric 4: the picked week is requested, and every section names it", async () => {
    // The test stub ($app/stores in vitest.config.js) is a writable.
    (page as unknown as Writable<{ url: URL }>).set({
      url: new URL(`http://localhost${route}`),
    });
    render(SomaWeekPicker, {
      props: { asOf: LATEST_WEEK, today: "2026-11-05" },
    });
    const input = screen.getByLabelText("Business date") as HTMLInputElement;
    expect(input.max).toBe("2026-11-05");
    await fireEvent.change(input, { target: { value: "2026-10-07" } });
    expect(mocks.goto).toHaveBeenCalledTimes(1);
    const target = mocks.goto.mock.calls[0][0] as string;
    expect(target).toBe(`${route}?asOf=2026-10-07`);

    // The fixture rows stand in for any week's holdings.
    mocks.searchPositions.mockResolvedValue(ROWS.map(positionOf));
    const data = await call(load, target);
    expect(asOfOf(requests()[0])).toBe("2026-10-07");
    expect(data.asOf).toBe("2026-10-07");
    const { container } = renderRoute(Page, data);
    const texts = sectionTexts(container);
    expect(texts[0]).toContain("As of Oct 7, 2026");
    expect(texts[1]).toContain("As of Oct 7, 2026");
    expect(texts[2]).toContain("as of Oct 7, 2026");
  });

  test("US-309: the recorded week's one search fills Positions by CUSIP, biggest first", async () => {
    mocks.searchPositions.mockImplementation(
      async (request: QueryPositionRequestProto) =>
        asOfOf(request) === RECORDED_AS_OF ? FINE_POSITIONS : PRIOR_POSITIONS
    );
    const data = await call(load, route);
    expect(data.asOf).toBe(RECORDED_AS_OF);
    expect(requests()).toHaveLength(3);
    if (!data.positions.ok) throw new Error(data.positions.message);
    expect(data.positions.data.rows).toHaveLength(434);

    const { container } = renderRoute(Page, data);
    const section = container.querySelector(
      'section[aria-labelledby="pos-title"]'
    ) as HTMLElement;
    expect(section.textContent).toContain("As of Nov 4, 2026");
    expect(section.textContent).toContain("Showing 1–100 of 434 positions");
    expect(section.querySelectorAll("tbody tr")).toHaveLength(100);
    expect(section.querySelector("tbody td")?.textContent).toBe(
      data.positions.data.rows[0].cusip
    );
  });

  test("US-321: zero-par rows with missing data in both weeks leave every section live, with the year-ago column", async () => {
    // As the live 2026-11-11 search returns them: matured holdings at par 0,
    // with no INFLATION_COMPENSATION and, here, no maturity.
    const week = "2026-11-11";
    const held = ROWS.map((r, i) => ({
      ...r,
      cusip: `91282C${String(i).padStart(3, "0")}`,
    }));
    const matured = {
      cusip: "912828FL9",
      productType: "TIPS",
      maturityDate: null,
      directedQuantity: "0",
      inflationCompensation: null,
    };
    const priorMatured = { ...matured, cusip: null };
    vi.setSystemTime(new Date("2026-11-12T15:00:00Z"));
    mocks.searchPositions.mockImplementation(
      async (request: QueryPositionRequestProto) =>
        (asOfOf(request) === week
          ? [...held, matured]
          : [...PRIOR_ROWS, priorMatured]
        ).map(positionOf)
    );
    const data = await call(load, `${route}?asOf=${week}`);
    expect(asOfOf(requests()[1])).toBe("2025-11-12");
    expect([
      data.snapshot.ok,
      data.findings.ok,
      data.maturity.ok,
      data.positions.ok,
    ]).toEqual([true, true, true, true]);

    const { container } = renderRoute(Page, data);
    const positions = container.querySelector(
      'section[aria-labelledby="pos-title"]'
    ) as HTMLElement;
    const texts = [...sectionTexts(container), positions.textContent ?? ""];
    for (const text of texts) {
      expect(text).toMatch(/[Aa]s of Nov 11, 2026/);
      expect(text).not.toMatch(/Unavailable/);
    }
    expect(positions.textContent).toContain(
      `Showing 1–${held.length} of ${held.length} positions`
    );
    expect(positions.textContent).not.toContain("912828FL9");

    // The year-ago column is filled, not a placeholder.
    const snapshot = container.querySelector(
      'section[aria-labelledby="snap-title"]'
    ) as HTMLElement;
    expect(snapshot.querySelector("thead")?.textContent).toContain(
      "Nov 12, 2025"
    );
    const prior = [...snapshot.querySelectorAll("td.prior")].map(
      (td) => td.textContent
    );
    expect(prior).toHaveLength(5);
    for (const value of prior) expect(value).toMatch(/^\d[\d,]*\.\d$/);
  });

  test.each([
    ["the latest week", "", "Nov 4, 2026", LATEST_WEEK],
    ["?asOf=2026-10-07", "?asOf=2026-10-07", "Oct 7, 2026", "2026-10-07"],
  ])(
    "metric 4 (US-309): a failed load for %s: Positions by CUSIP names the week and is unavailable, with no placeholder or mock row",
    async (_name, query, label, week) => {
      mocks.searchPositions.mockRejectedValue(new Error("14 UNAVAILABLE"));
      const data = await call(load, `${route}${query}`);
      expect(asOfOf(requests()[0])).toBe(week);
      expect(requests()[0].getFieldsList()).toEqual(SOMA_POSITION_FIELDS);
      expect(data.positions).toEqual({
        ok: false,
        message: `Unavailable for ${label}: the live SOMA holdings could not be loaded.`,
      });

      const { container } = renderRoute(Page, data);
      const section = container.querySelector(
        'section[aria-labelledby="pos-title"]'
      ) as HTMLElement;
      expect(section.textContent).toContain(`As of ${label}`);
      expect(section.textContent).toContain(`Unavailable for ${label}`);
      expect(section.querySelectorAll("table, tbody tr")).toHaveLength(0);
      expect(section.textContent).not.toMatch(
        /\[(Security|Type|Date|Par|%|N|TOTAL)\]|Showing/
      );
      const html = container.innerHTML;
      expect(MOCK_FIGURES.filter((f) => html.includes(f))).toEqual([]);
    }
  );

  test.each([
    ["2026-10-16", "2026-10-14"], // a Friday → its week's Wednesday
    ["2026-10-14", "2026-10-14"],
    ["garbage", LATEST_WEEK],
    ["2026-02-30", LATEST_WEEK],
    ["2099-01-01", LATEST_WEEK],
    ["", LATEST_WEEK],
  ])("metric 4: ?asOf=%s requests the week of %s", async (asked, week) => {
    respond();
    const data = await call(load, `${route}?asOf=${asked}`);
    expect(data.asOf).toBe(week);
    expect(asOfOf(requests()[0])).toBe(week);
  });
});
