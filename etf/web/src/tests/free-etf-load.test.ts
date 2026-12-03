/**
 * US-334: /free/spy's server load (since US-338,
 * src/routes/free/etf/[ticker=etf]/+page.server.ts for slug "spy") and its
 * three charts. The load reads SPY's SHARES_OUTSTANDING, NAV_PER_SHARE
 * and TOTAL_NET_ASSETS through the broker with the server-held
 * FT_HOMEPAGE_API_KEY, via ledger-models' SecurityMetricService (LM-485),
 * and derives the flows on the server. A mocked SecurityMetric Search
 * response flows through the real wrapper into each chart (metric 2).
 * US-336: the fee chart reads EXPENSE_RATIO (history over the AUM range,
 * plus GetLatest on the AUM start) and is filled, or says Unavailable and
 * why, without touching the other charts.
 *
 * The broker's SecurityMetric client and the SPY lookup are stubbed; the
 * e2e spec covers the real backend.
 *
 * MockRepos: the API key's tests were removed or cut down (the mock needs
 * no key): "an unset key makes every section unavailable" is gone, and the
 * lookup and connection are checked without the key. SecurityMetricClient
 * is stubbed in shared/ledger.ts (the one ledger-models loader here), not
 * at its deep package path; imports point at this layout.
 */
import { render } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import Decimal from "decimal.js";

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  connection: vi.fn(),
  clients: [] as { args: unknown[]; requests: unknown[]; latest: unknown[] }[],
  series: {} as Record<number, [string, string][] | Error>,
  /** US-338: per-security series (by UUID string), ahead of `series`. */
  seriesBy: {} as Record<string, Record<number, [string, string][]>>,
  /** GetLatest's point per metric; unset is "no point on or before". */
  latest: {} as Record<number, [string, string] | Error>,
}));

vi.mock("$lib/security", () => ({
  FetchSecurityProtoByIdentifier: mocks.lookup,
}));
vi.mock("$lib/grpc-auth", () => ({ getServiceConnection: mocks.connection }));
vi.mock(
  "../../../shared/ledger",
  async (importOriginal) => {
    const real = await importOriginal<typeof import("../../../shared/ledger")>();
    const { EventEmitter } = await import("events");
    const { Decimal } = await import("decimal.js");
    const { SearchSecurityMetricResponseProto, SecurityMetricSeriesProto, MetricPoint, pointToProto, toLocalDate, GetLatestSecurityMetricResponseProto, UUID } = real;
    class SecurityMetricClient {
      requests: any[] = [];
      latest: any[] = [];
      constructor(...args: unknown[]) {
        mocks.clients.push({
          args,
          requests: this.requests,
          latest: this.latest,
        });
      }
      // As the price service answers: one series per pair, with no points
      // when nothing is stored on or before the date.
      getLatest(request: any, callback: (err: unknown, res?: unknown) => void) {
        this.latest.push(request);
        const metric = request.getMetricsList()[0];
        const point = mocks.latest[metric];
        setTimeout(() => {
          if (point instanceof Error) {
            callback(point);
            return;
          }
          const series = new SecurityMetricSeriesProto()
            .setSecurityId(request.getSecurityIdsList()[0])
            .setMetric(metric)
            .setPointsList(
              point
                ? [
                    pointToProto(
                      new MetricPoint(
                        toLocalDate(point[0]),
                        new Decimal(point[1])
                      )
                    ),
                  ]
                : []
            );
          callback(
            null,
            new GetLatestSecurityMetricResponseProto().setSeriesList([series])
          );
        }, 0);
      }
      search(request: any) {
        this.requests.push(request);
        const stream = new EventEmitter();
        const metric = request.getMetricsList()[0];
        const id = UUID.fromUUIDProto(request.getSecurityId())?.toString();
        const rows =
          (id ? mocks.seriesBy[id]?.[metric] : undefined) ??
          mocks.series[metric] ??
          [];
        setTimeout(() => {
          if (rows instanceof Error) {
            stream.emit("error", rows);
            return;
          }
          const series = new SecurityMetricSeriesProto()
            .setSecurityId(request.getSecurityId())
            .setMetric(request.getMetricsList()[0])
            .setPointsList(
              rows.map(([d, v]) =>
                pointToProto(new MetricPoint(toLocalDate(d), new Decimal(v)))
              )
            );
          stream.emit(
            "data",
            new SearchSecurityMetricResponseProto().setSeries(series)
          );
          stream.emit("end");
        }, 0);
        return stream;
      }
      close() {}
    }
    return { ...real, SecurityMetricClient };
  }
);

import {
  IdentifierTypeProto,
  SecurityMetricTypeProto,
  SecurityProto,
  UUID,
} from "../../../shared/ledger";
import { load } from "../routes/[ticker=etf]/+page.server";
import { ETF_FORMULAS, type Section, type EtfPageData } from "$lib/free/etf";
import { feesSpec } from "$lib/free/charts";
import { etfFeeNote, findEtf, type EtfFund } from "$lib/free/etf/funds";
import EtfShares from "../components/etf/EtfShares.svelte";
import EtfFlows from "../components/etf/EtfFlows.svelte";
import EtfFees from "../components/etf/EtfFees.svelte";

const SPY_UUID = UUID.random();

const DAYS = [
  "2026-08-28",
  "2026-08-31",
  "2026-09-01",
  "2026-09-30",
  "2026-10-01",
  "2026-10-30",
];
const SHARES: [string, string][] = DAYS.map((d, i) => [
  d,
  String(1_000_000_000 + i * 5_000_000),
]);
const NAV: [string, string][] = DAYS.map((d, i) => [d, String(600 + i)]);
const TNA: [string, string][] = DAYS.map((d, i) => [
  d,
  new Decimal(SHARES[i][1]).times(NAV[i][1]).toString(),
]);

const RATIO = SecurityMetricTypeProto.EXPENSE_RATIO;
// Stored in percent: 0.0945 = 0.0945% a year. First point mid-September.
const RATIO_HISTORY: [string, string][] = [["2026-09-15", "0.0945"]];

function stubAll() {
  mocks.series[SecurityMetricTypeProto.SHARES_OUTSTANDING] = SHARES;
  mocks.series[SecurityMetricTypeProto.NAV_PER_SHARE] = NAV;
  mocks.series[SecurityMetricTypeProto.TOTAL_NET_ASSETS] = TNA;
  mocks.series[RATIO] = RATIO_HISTORY;
}

/** Every weekday from `from` to `to`, ISO. */
function weekdays(from: string, to: string): string[] {
  const days: string[] = [];
  for (
    let d = new Date(`${from}T00:00:00Z`);
    d.toISOString().slice(0, 10) <= to;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

/** May–Jul 2026 TNA at 365,000 a day: 1 a day at 0.1%. */
const TNA_MAY_JUL: [string, string][] = weekdays(
  "2026-05-01",
  "2026-07-31"
).map((d) => [d, "365000"]);

function requestedMetrics(): number[] {
  return mocks.clients.flatMap((c) =>
    c.requests.map((r: any) => r.getMetricsList()[0])
  );
}

function latestRequests(): any[] {
  return mocks.clients.flatMap((c) => c.latest);
}

function iso(d: any): string {
  return `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(
    d.getDay()
  ).padStart(2, "0")}`;
}

const SPY = findEtf("spy") as EtfFund;
// SPY's fee note, as /free/spy showed it before US-338.
const SPY_FEE_NOTE =
  "Estimate. SPY is a unit investment trust: its expense ratio pays the trustee (State Street), the S&P index licence and marketing costs.";

async function callLoad(ticker = "spy"): Promise<EtfPageData> {
  return load({ params: { ticker } });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-03T12:00:00Z"));
  mocks.lookup.mockResolvedValue(
    new SecurityProto().setUuid(SPY_UUID.toUUIDProto())
  );
  mocks.connection.mockImplementation(() => ({
    url: "broker.test:80",
    credentials: {},
    interceptors: [],
    clientOptions: {},
  }));
  stubAll();
});

afterEach(() => {
  vi.useRealTimers();
  mocks.lookup.mockReset();
  mocks.connection.mockReset();
  mocks.clients.length = 0;
  for (const k of Object.keys(mocks.series)) delete mocks.series[Number(k)];
  for (const k of Object.keys(mocks.latest)) delete mocks.latest[Number(k)];
  for (const k of Object.keys(mocks.seriesBy)) delete mocks.seriesBy[k];
});

describe("US-338 metric 1: one shared loader for every fund in the config", () => {
  const TQQQ_UUID = UUID.random();
  const TQQQ_SHARES: [string, string][] = DAYS.map((d, i) => [
    d,
    String(300_000_000 + i * 1_000_000),
  ]);
  const TQQQ_NAV: [string, string][] = DAYS.map((d, i) => [d, String(90 + i)]);
  const TQQQ_TNA: [string, string][] = DAYS.map((d, i) => [
    d,
    new Decimal(TQQQ_SHARES[i][1]).times(TQQQ_NAV[i][1]).toString(),
  ]);

  beforeEach(() => {
    mocks.lookup.mockImplementation(async (_type: unknown, ticker: string) =>
      new SecurityProto().setUuid(
        (ticker === "TQQQ" ? TQQQ_UUID : SPY_UUID).toUUIDProto()
      )
    );
    mocks.seriesBy[TQQQ_UUID.toString()] = {
      [SecurityMetricTypeProto.SHARES_OUTSTANDING]: TQQQ_SHARES,
      [SecurityMetricTypeProto.NAV_PER_SHARE]: TQQQ_NAV,
      [SecurityMetricTypeProto.TOTAL_NET_ASSETS]: TQQQ_TNA,
      [RATIO]: [["2026-09-01", "0.78"]],
    };
  });

  test.each([
    ["spy", "SPY", SPY_UUID, SHARES, TNA, "1993-01-22"],
    ["tqqq", "TQQQ", TQQQ_UUID, TQQQ_SHARES, TQQQ_TNA, "2010-02-09"],
  ] as const)(
    "%s: all three sections from the fund's own series, searched by its ID from its launch",
    async (slug, ticker, uuid, shares, tna, from) => {
      const data = await callLoad(slug);
      expect(data.fund.ticker).toBe(ticker);
      expect(mocks.lookup).toHaveBeenCalledTimes(1);
      expect(mocks.lookup).toHaveBeenCalledWith(
        IdentifierTypeProto.EXCH_TICKER,
        ticker
      );
      expect(data.shares).toEqual({ ok: true, data: shares });
      expect(data.latest.ok && data.latest.data.value).toBe(
        shares[shares.length - 1][1]
      );
      expect(data.flows.ok && data.flows.data.at(-1)?.aumEnd).toBe(
        tna[tna.length - 1][1]
      );
      expect(data.fees.ok).toBe(true);

      const requests = mocks.clients.flatMap((c) => c.requests as any[]);
      expect(requests.map((r) => r.getMetricsList()[0]).sort()).toEqual(
        [
          SecurityMetricTypeProto.SHARES_OUTSTANDING,
          SecurityMetricTypeProto.NAV_PER_SHARE,
          SecurityMetricTypeProto.TOTAL_NET_ASSETS,
          RATIO,
        ].sort()
      );
      for (const r of requests) {
        expect(UUID.fromUUIDProto(r.getSecurityId())?.toString()).toBe(
          uuid.toString()
        );
        if (r.getMetricsList()[0] !== RATIO) {
          expect(iso(r.getStartDate())).toBe(from);
        }
      }
    }
  );

  test("TQQQ's fee months use its own stored ratio and AUM", async () => {
    const data = await callLoad("tqqq");
    expect(data.fees.ok).toBe(true);
    if (!data.fees.ok) return;
    expect(data.fees.data.ratioFrom).toBe("2026-09-01");
    // Sep 1–29 at the Sep 1 TNA, Sep 30 at its own: Σ × 0.78 ÷ (100 × 365).
    const sep1 = new Decimal(TQQQ_TNA[2][1]);
    const sep30 = new Decimal(TQQQ_TNA[3][1]);
    const fee = sep1.times(29).plus(sep30).times("0.78").dividedBy(36500);
    const sep = data.fees.data.months.find((m) => m.month === "2026-09");
    // feeRevenue divides day by day, so the last digits can differ.
    expect(Number(sep?.fee)).toBeCloseTo(fee.toNumber(), 6);
  });

  test("US-346 guardrail 3: TQQQ's fee chart gets the run-rate line and right axis", async () => {
    const data = await callLoad("tqqq");
    expect(data.fees.ok).toBe(true);
    if (!data.fees.ok) return;
    const { getByText } = render(EtfFees, {
      props: { fund: data.fund, fees: data.fees },
    });
    expect(getByText("Annualised run rate (right axis)")).toBeTruthy();
    const spec = feesSpec(data.fees.data.months);
    expect(spec.data[1].yaxis).toBe("y2");
    expect(spec.layout.yaxis2.title.text).toBe(
      "Annualised run rate ($ per year)"
    );
    const sep = data.fees.data.months.find((m) => m.month === "2026-09");
    expect(sep?.days).toBe(30);
  });

  test("guardrail: a split-sized step in TQQQ's shares passes through as stored", async () => {
    const split: [string, string][] = [
      ["2026-10-28", "150000000"],
      ["2026-10-29", "300000000"],
      ["2026-10-30", "300500000"],
    ];
    mocks.seriesBy[TQQQ_UUID.toString()][
      SecurityMetricTypeProto.SHARES_OUTSTANDING
    ] = split;
    const data = await callLoad("tqqq");
    expect(data.shares).toEqual({ ok: true, data: split });
    expect(data.latest.ok && data.latest.data.value).toBe("300500000");
  });

  test.each(["xyz", "SPY", "constructor", "__proto__", "toString", "", "spy "])(
    "%j is a 404, before the key is used or any client is built",
    async (slug) => {
      await expect(callLoad(slug)).rejects.toMatchObject({
        status: 404,
      });
      expect(mocks.lookup).not.toHaveBeenCalled();
      expect(mocks.connection).not.toHaveBeenCalled();
      expect(mocks.clients).toHaveLength(0);
    }
  );
});

describe("guardrail 1: SecurityMetricService through the broker (here the mock server)", () => {
  test("the SPY lookup and the SecurityMetric client use the service connection", async () => {
    await callLoad();
    expect(mocks.lookup).toHaveBeenCalledWith(
      IdentifierTypeProto.EXCH_TICKER,
      "SPY"
    );
    expect(mocks.connection).toHaveBeenCalledWith();
    expect(mocks.clients).toHaveLength(1);
    expect(mocks.clients[0].args[0]).toBe("broker.test:80");
  });

  test("the three series and EXPENSE_RATIO are searched for SPY's ID, and nothing else", async () => {
    await callLoad();
    expect(requestedMetrics().sort()).toEqual(
      [
        SecurityMetricTypeProto.SHARES_OUTSTANDING,
        SecurityMetricTypeProto.NAV_PER_SHARE,
        SecurityMetricTypeProto.TOTAL_NET_ASSETS,
        RATIO,
      ].sort()
    );
    for (const c of mocks.clients) {
      for (const r of c.requests as any[]) {
        expect(UUID.fromUUIDProto(r.getSecurityId())?.toString()).toBe(
          SPY_UUID.toString()
        );
      }
    }
  });
});

describe("guardrail 2: the ratio comes only from the stored EXPENSE_RATIO series", () => {
  test("history from the AUM start to the page's date, and GetLatest on the AUM start, for SPY", async () => {
    await callLoad();
    const [search] = mocks.clients
      .flatMap((c) => c.requests as any[])
      .filter((r) => r.getMetricsList()[0] === RATIO);
    expect(UUID.fromUUIDProto(search.getSecurityId())?.toString()).toBe(
      SPY_UUID.toString()
    );
    expect(iso(search.getStartDate())).toBe(TNA[0][0]);
    expect(iso(search.getEndDate())).toBe("2026-11-03");

    const latest = latestRequests();
    expect(latest).toHaveLength(1);
    expect(latest[0].getMetricsList()).toEqual([RATIO]);
    expect(
      latest[0]
        .getSecurityIdsList()
        .map((u: any) => UUID.fromUUIDProto(u)?.toString())
    ).toEqual([SPY_UUID.toString()]);
    expect(iso(latest[0].getDate())).toBe(TNA[0][0]);
  });

  test("without TOTAL_NET_ASSETS no ratio is read, and fees carry the TNA reason", async () => {
    mocks.series[SecurityMetricTypeProto.TOTAL_NET_ASSETS] = [];
    const data = await callLoad();
    expect(data.fees).toEqual({
      ok: false,
      message: "Unavailable: no TOTAL_NET_ASSETS values are stored for SPY.",
    });
    expect(requestedMetrics()).not.toContain(RATIO);
    expect(latestRequests()).toHaveLength(0);
  });
});

describe("metric 2: the fee chart from mocked EXPENSE_RATIO and AUM series", () => {
  test("filled, with no bar and a note for the months before the first ratio point", async () => {
    // First point 15 May, nothing before it (GetLatest's empty series).
    mocks.series[SecurityMetricTypeProto.TOTAL_NET_ASSETS] = TNA_MAY_JUL;
    mocks.series[RATIO] = [["2026-05-15", "0.1"]];
    const data = await callLoad();
    expect(data.fees).toEqual({
      ok: true,
      data: {
        months: [
          { month: "2026-05", fee: null, days: 31 },
          { month: "2026-06", fee: "30", days: 30 },
          { month: "2026-07", fee: "31", days: 31 },
        ],
        ratioFrom: "2026-05-15",
      },
    });
    const { container, getByTestId } = render(EtfFees, {
      props: { fund: SPY, fees: data.fees },
    });
    expect(getByTestId("etf-fees-plot")).toBeTruthy();
    expect(container.querySelector("svg")).toBeNull();
    // May has no bar: a null value, never 0 (US-337: the Plotly trace).
    expect(
      feesSpec(data.fees.ok ? data.fees.data.months : []).data[0].y
    ).toEqual([null, 30 / 1e6, 31 / 1e6]);
    expect(getByTestId("etf-fee-gap-note").textContent).toBe(
      "No estimate before Jun 2026: SPY's first stored expense ratio is dated May 15, 2026."
    );
  });

  test("a prior point alone (no history in range) applies from the first day", async () => {
    mocks.series[SecurityMetricTypeProto.TOTAL_NET_ASSETS] = TNA_MAY_JUL;
    mocks.series[RATIO] = [];
    mocks.latest[RATIO] = ["2026-04-20", "0.1"];
    const data = await callLoad();
    expect(data.fees.ok).toBe(true);
    if (!data.fees.ok) return;
    expect(data.fees.data.months[0]).toEqual({
      month: "2026-05",
      fee: "31",
      days: 31,
    });
    expect(data.fees.data.ratioFrom).toBe("2026-04-20");
    const { queryByTestId } = render(EtfFees, {
      props: { fund: SPY, fees: data.fees },
    });
    expect(queryByTestId("etf-fee-gap-note")).toBeNull();
  });

  // The shares, latest and flows sections with the ratio read as stubbed.
  async function baseline() {
    const { latest, shares, flows } = await callLoad();
    mocks.clients.length = 0;
    return { latest, shares, flows };
  }

  test("an empty series: Unavailable with the reason; the other charts unchanged", async () => {
    const before = await baseline();
    mocks.series[RATIO] = [];
    const data = await callLoad();
    expect(data.fees).toEqual({
      ok: false,
      message: "Unavailable: no EXPENSE_RATIO values are stored for SPY.",
    });
    expect({
      latest: data.latest,
      shares: data.shares,
      flows: data.flows,
    }).toEqual(before);
    const { container } = render(EtfFees, {
      props: { fund: SPY, fees: data.fees },
    });
    expect(container.textContent).toContain(
      "Unavailable: no EXPENSE_RATIO values are stored for SPY."
    );
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("[data-testid$=plot]")).toBeNull();
  });

  test.each([
    [
      "the history search",
      () => (mocks.series[RATIO] = new Error("14 UNAVAILABLE: broker down")),
    ],
    [
      "GetLatest",
      () => (mocks.latest[RATIO] = new Error("14 UNAVAILABLE: broker down")),
    ],
  ])(
    "%s erroring: Unavailable with the reason; the other charts unchanged",
    async (_name, fail) => {
      const before = await baseline();
      fail();
      const data = await callLoad();
      expect(data.fees).toEqual({
        ok: false,
        message:
          "Unavailable: EXPENSE_RATIO could not be read (14 UNAVAILABLE: broker down).",
      });
      expect({
        latest: data.latest,
        shares: data.shares,
        flows: data.flows,
      }).toEqual(before);
      expect(data.shares.ok && data.flows.ok && data.latest.ok).toBe(true);
      const { container } = render(EtfFees, {
        props: { fund: SPY, fees: data.fees },
      });
      expect(container.textContent).toContain(
        "Unavailable: EXPENSE_RATIO could not be read (14 UNAVAILABLE: broker down)."
      );
      expect(container.querySelector("svg")).toBeNull();
      expect(container.querySelector("[data-testid$=plot]")).toBeNull();
    }
  );
});

describe("metric 2: each chart renders from a mocked SecurityMetric response", () => {
  test("the load turns the response into shares, latest and flows", async () => {
    const data = await callLoad();
    expect(data.asOf).toBe("2026-11-03");
    expect(data.shares).toEqual({ ok: true, data: SHARES });
    expect(data.latest).toEqual({
      ok: true,
      data: {
        date: "2026-10-30",
        value: "1025000000",
        ageDays: 4,
        stale: false,
      },
    });
    expect(data.flows.ok).toBe(true);
    if (!data.flows.ok) return;
    expect(data.flows.data.map((m) => m.month)).toEqual([
      "2026-08",
      "2026-09",
      "2026-10",
    ]);
    // Sep: (1,010M − 1,005M) × 602 + (1,015M − 1,010M) × 603 = 6,025M.
    expect(data.flows.data[1].netFlows).toBe("6025000000");
  });

  test("shares chart: a Plotly plot, its name and legend (axes and range buttons: free-charts.test.ts)", async () => {
    const data = await callLoad();
    const { container, getByText, getByTestId } = render(EtfShares, {
      props: { fund: SPY, shares: data.shares, asOf: data.asOf },
    });
    expect(getByTestId("etf-shares-plot")).toHaveAccessibleName(
      "Shares outstanding: from 1,000,000,000 on Aug 28, 2026 to 1,025,000,000 on Oct 30, 2026"
    );
    expect(getByText("Shares outstanding, daily")).toBeTruthy();
    expect(container.querySelector("svg")).toBeNull();
    // The fixture spans two months, so 1Y and 5Y can't be filled: notes.
    expect(container.querySelector("#etf-shares-note-1Y")?.textContent).toBe(
      "1Y needs history from Nov 3, 2025. The series starts Aug 28, 2026."
    );
  });

  test("flows chart: a Plotly plot, legend and formulas", async () => {
    const data = await callLoad();
    const { container, getByText, getByTestId } = render(EtfFlows, {
      props: { fund: SPY, flows: data.flows },
    });
    expect(getByTestId("etf-flows-plot")).toHaveAccessibleName(
      /^Monthly change in SPY's assets under management, Aug 2026 to Oct 2026, stacked/
    );
    expect(container.querySelector("svg")).toBeNull();
    expect(getByText("Net flows")).toBeTruthy();
    expect(getByText("Market move")).toBeTruthy();
    expect(getByText("Month-end AUM (right axis)")).toBeTruthy();
    for (const formula of [
      ETF_FORMULAS.aum,
      ETF_FORMULAS.flows,
      ETF_FORMULAS.market,
    ]) {
      expect(getByText(formula)).toBeTruthy();
    }
  });

  test("fee chart: a Plotly plot, legend, formula, and it says it is an estimate", async () => {
    const data = await callLoad();
    expect(data.fees.ok).toBe(true);
    const { getByText, getByTestId } = render(EtfFees, {
      props: { fund: SPY, fees: data.fees },
    });
    expect(getByTestId("etf-fees-plot")).toHaveAccessibleName(
      "Estimated SPY sponsor fee revenue per month and its annualised run rate, Aug 2026 to Oct 2026"
    );
    expect(getByText(/Estimated gross fee\s+revenue/)).toBeTruthy();
    expect(getByText(ETF_FORMULAS.fee)).toBeTruthy();
    expect(getByText(SPY_FEE_NOTE)).toBeTruthy();
    expect(etfFeeNote(SPY)).toBe(SPY_FEE_NOTE);
    expect(ETF_FORMULAS.fee).toContain(
      "weekends and holidays use the prior trading day's AUM"
    );
  });

  test("US-346 metric 3: the legend names both series and the caption states the run-rate formula", async () => {
    const data = await callLoad();
    const { getByText, getByTestId } = render(EtfFees, {
      props: { fund: SPY, fees: data.fees },
    });
    expect(
      getByText(/Estimated gross fee\s+revenue \(left axis\)/)
    ).toBeTruthy();
    expect(getByText("Annualised run rate (right axis)")).toBeTruthy();
    const caption = getByTestId("etf-fee-run-rate-caption").textContent ?? "";
    expect(caption.replace(/\s+/g, " ")).toContain(
      "(month's fee ÷ days covered) × 365"
    );
    expect(caption).toContain("Bars: each month's estimated fee.");
  });
});

describe("metric 2: with its data missing, each chart says Unavailable and why", () => {
  // No plot and no 0 figure: a gap is never shown as zero.
  function expectNoFigure(container: HTMLElement) {
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("[data-testid$=plot]")).toBeNull();
    expect(container.textContent).not.toMatch(/\$0\b|(^|\s)0(\s|$|[.,])/);
  }

  test("shares: a failed SHARES_OUTSTANDING search", async () => {
    mocks.series[SecurityMetricTypeProto.SHARES_OUTSTANDING] = new Error(
      "14 UNAVAILABLE: broker down"
    );
    const data = await callLoad();
    expect(data.shares.ok).toBe(false);
    expect(data.latest.ok).toBe(false);
    const reason = (data.shares as { message: string }).message;
    expect(reason).toMatch(
      /^Unavailable: SHARES_OUTSTANDING could not be read/
    );
    const { container } = render(EtfShares, {
      props: { fund: SPY, shares: data.shares, asOf: data.asOf },
    });
    expect(container.textContent).toContain(reason);
    expectNoFigure(container);
  });

  test("flows: no NAV_PER_SHARE stored, while shares still render", async () => {
    mocks.series[SecurityMetricTypeProto.NAV_PER_SHARE] = [];
    const data = await callLoad();
    expect(data.shares.ok).toBe(true);
    expect(data.flows).toEqual({
      ok: false,
      message: "Unavailable: no NAV_PER_SHARE values are stored for SPY.",
    });
    const { container } = render(EtfFlows, {
      props: { fund: SPY, flows: data.flows },
    });
    expect(container.textContent).toContain(
      "Unavailable: no NAV_PER_SHARE values are stored for SPY."
    );
    expectNoFigure(container);
  });

  test("fees: no EXPENSE_RATIO stored", async () => {
    mocks.series[RATIO] = [];
    const data = await callLoad();
    const { container } = render(EtfFees, {
      props: { fund: SPY, fees: data.fees },
    });
    expect(container.textContent).toContain(
      "Unavailable: no EXPENSE_RATIO values are stored for SPY."
    );
    expect(container.textContent).toContain("Estimate.");
    expectNoFigure(container);
  });

  test.each([
    ["EtfShares", EtfShares, "shares"],
    ["EtfFlows", EtfFlows, "flows"],
    ["EtfFees", EtfFees, "fees"],
  ] as const)("%s shows any reason it is given", (_name, Component, prop) => {
    const section: Section<never> = {
      ok: false,
      message: "Unavailable: SPY could not be found (NOT_FOUND).",
    };
    const { container } = render(Component as any, {
      props:
        prop === "shares"
          ? { fund: SPY, shares: section, asOf: "2026-11-03" }
          : { fund: SPY, [prop]: section },
    });
    expect(container.textContent).toContain(
      "Unavailable: SPY could not be found (NOT_FOUND)."
    );
    expectNoFigure(container);
  });

  test("a failed SPY lookup makes every section unavailable, naming it", async () => {
    mocks.lookup.mockRejectedValue(
      new Error("No security found for EXCH_TICKER: SPY")
    );
    const data = await callLoad();
    for (const section of [data.latest, data.shares, data.flows]) {
      expect(section).toEqual({
        ok: false,
        message:
          "Unavailable: SPY could not be found (No security found for EXCH_TICKER: SPY).",
      });
    }
    expect(mocks.clients).toHaveLength(0);
  });
});

describe("guardrail 3: no chart library", () => {
  test("package.json gains no chart package (plotly.js-dist is the homepage's, from before)", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf-8"));
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(
      names.filter((n) =>
        /chart|d3|plotly|echarts|highcharts|vega|nivo|apex|victory|recharts|layercake/i.test(
          n
        )
      )
    ).toEqual(["plotly.js-dist"]);
  });
});
