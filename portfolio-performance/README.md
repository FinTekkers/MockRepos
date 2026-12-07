# portfolio-performance

A standalone, offline **starter project** for portfolio performance: daily
market value, time-weighted return (daily linking), money-weighted return
(XIRR), period returns (MTD, QTD, YTD, since inception) and a comparison
with SPY, with a small page that has a growth chart and a returns table.

It is not a copy of a live fintekkers.org page. It is a starting point that
follows the same layout and rules as `fx-forwards/` (itself from
`sigma-moves/`): recorded data, a mock gRPC backend and a SvelteKit page,
with no database and no network access at run or test time.

The logic is deliberately small: plain functions in
`web/src/lib/perf/performance.ts`, with **"Extend here"** notes saying what
a real implementation would add.

**The portfolio is synthetic.** Its holdings, trades and deposits and
withdrawals (`data/portfolio.json`) were made up for this project, and the
file and the page say so. **Only the daily closes are real recorded data**,
from FinTekkers' price service.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network**, to fetch packages from the public npm
registry. After that, every command runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5191/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50068 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page has an as-of date picker (default: the last close, 4 Dec 2026)
and shows:

- the market value, net contributions, gain and cash, with TWR vs SPY and
  MWR since inception;
- the growth of $10,000 since inception, for the portfolio (by TWR) and
  for SPY, with the cash-flow dates marked;
- a returns table: MTD, QTD, YTD and since inception, each with TWR, SPY,
  excess and MWR, plus an annualized row for periods of a year or more;
- holdings and weights on the as-of date, and the list of flows.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests of the performance logic (a hand-worked toy portfolio, XIRR cases, the real data against an independent computation), the mock services (in-process), reads over loopback gRPC (the services and the page's server load), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/perf/`)

| File | What it does |
| --- | --- |
| `performance.ts` | `dailyValues`, `dailyReturns`, `twr`, `xirr`, `mwrFlows`, `periodBase` / `periodTable`, `benchmarkReturn`, `growth`, `summary` |
| `portfolio.ts` | `parsePortfolio`: the one validator for `data/portfolio.json` |
| `GrowthChart.svelte` | the growth chart, as inline SVG (no chart library) |
| `format.ts`, `types.ts` | display helpers and shared types |

The conventions:

- **Calendar:** SPY's trading days from inception. A ticker with no close
  on a day keeps its last close (none is missing in this data).
- **Daily market value:** cash plus shares × close. A trade happens at the
  recorded close of its date and moves cash; a flow on a non-trading day,
  a sale of more shares than are held, or negative cash is an error.
- **Flows happen at the close.** A day's return is
  r_t = (MV_t − F_t) / MV_(t−1) − 1, where F_t is that day's deposit (+)
  or withdrawal (−).
- **TWR:** the product of (1 + r_t) over the period, minus 1.
- **MWR:** the XIRR (ACT/365) of the investor's cash flows: the starting
  value paid in, each deposit paid in, each withdrawal and the ending value
  taken out.
  - It is solved for the daily log rate by bisection, so it cannot diverge
    on short periods.
  - The table shows it over the period. It is annualized only on the
    "annualized" row, for periods of 365 days or more.
- **Periods:** a period runs from the close of the last trading day
  **before** it starts. For example, as of 4 Dec 2026, MTD is from the
  30 Nov close and YTD from the 31 Dec 2025 close. If the portfolio did not
  exist yet, the period runs from inception and the page marks it with `*`.
- **Benchmark:** SPY close-to-close over the same dates. Excess is TWR
  minus SPY (arithmetic).

Simplifications: cash earns nothing; there are no fees, dividends as cash,
or taxes; and the closes are used as recorded (see Data). Extend here:
interest on cash, dividends and fees, intraday or start-of-day flows,
geometric excess, more periods (1Y, 3Y, by calendar year), contribution
and attribution by holding.

## The synthetic portfolio (`data/portfolio.json`)

| Date | Flow | Trades (at that day's recorded close) | Cash after |
| --- | --- | --- | --- |
| 2025-10-13 (inception) | +100,000 | buy AAPL 100, MSFT 50, NVDA 100, XLK 200 | 2,673.93 |
| 2026-01-15 | +25,000 | buy XLK 100, NVDA 50 | 3,849.54 |
| 2026-04-01 | −15,000 | sell MSFT 35 | 1,725.31 |
| 2026-07-01 | +20,000 | buy AAPL 40, MSFT 20 | 2,289.10 |
| 2026-10-01 | −10,000 | sell NVDA 45 | 2,677.80 |

The inception date is 13 Oct 2025 because that is the first day
FinTekkers holds closes for the single stocks (AAPL, MSFT and NVDA).

## Results on the recorded data (as of 4 Dec 2026)

Market value **$129,667.65**, net contributions $120,000.00, gain
$9,667.65.

| Period | From close of | TWR | SPY | Excess | MWR |
| --- | --- | --- | --- | --- | --- |
| MTD | 30 Nov 2026 | −3.13% | −0.66% | −2.47% | −3.13% |
| QTD | 30 Sep 2026 | −13.49% | −4.53% | −8.96% | −13.45% |
| YTD | 31 Dec 2025 | +7.93% | +7.60% | +0.32% | +7.05% |
| Since inception | 13 Oct 2025 | +9.13% | +10.99% | −1.87% | +8.32% |
| annualized (417 days) | | +7.94% | +9.56% | −1.62% | +7.24% |

MWR weights each stretch by the money invested at the time, so it differs
from TWR: here the $25,000 added on 15 Jan went in ahead of the spring
fall, and $15,000 came out on 1 Apr, near the low.

## Offline: enforced, not just documented

The setup is the same as in `sigma-moves/` and `fx-forwards/`.

- **Guard:** `shared/offline-guard.mjs` (copied unchanged) patches
  `net.Socket#connect`, `dns.lookup`, `dns.promises.lookup`, every
  `dns.resolve*` and `fetch`. Anything other than 127.0.0.0/8, ::1 or
  localhost throws `OfflineViolation`. It is loaded:
  - by vitest (`setupFiles`);
  - in both processes `npm run dev` starts (`NODE_OPTIONS=--import`);
  - by the mock server itself.

  `mock-services/test/offline-guard.test.ts` checks that the guard works.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  runs the suite in a loopback-only namespace: `unshare -rn`, or
  `sudo -n unshare -n` on the FinTekkers box (where AppArmor blocks
  unprivileged user namespaces), dropping back to the calling user.
- **Nothing phones home:** `.npmrc` turns off npm's update notifier,
  funding and audit calls; the IBM Plex fonts come from `@fontsource/*`;
  the chart is inline SVG (no Plotly, CDN or analytics); the servers bind to
  127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages + the synthetic portfolio (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (copied from fx-forwards)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (copied from fx-forwards)
  src/server.ts    grpc-js wiring (copied; default port 50068)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/perf/    the starter logic (see above)
  src/lib/server/  closes.ts (gRPC reads, from fx-forwards), performance.ts (the server load)
  src/tests/       performance and page-load tests
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json` (the same version as the other projects); mock-services, web and the recorder all load it through `shared/ledger.ts` |
| `fx-forwards/` (this repo): layout, `shared/`, `mock-services/`, `closes.ts`, scripts, layout and styling | as of 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

Changes from the `fx-forwards` copies:

- **`closes.ts`:** default address 50068; `Close` comes from
  `$lib/perf/types`. Everything is found by `EXCH_TICKER`.
- **`server.ts`, `dev.mjs`, `vite.config.ts`:** ports 50068 and 5191.
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`:** unchanged apart from header comments.

## Data

Recorded on 7 Dec 2026, 20:06 UTC, through `scripts/record.ts` over gRPC:
ledger-service on 127.0.0.1:8082 and price-service on 127.0.0.1:8083, with
no broker and no key.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | 5 `SecurityProto`s found by `EXCH_TICKER`: AAPL, MSFT, NVDA (product type 20) and XLK, SPY (23) | 2.2 KB |
| `data/prices/<TICKER>.jsonl` (5 files) | 289 `PriceProto` daily closes each, 2025-10-13 → 2026-12-04, oldest first | 56.6 KB each, 283 KB in total |
| `data/index.json` | when and where it was recorded; the window; per ticker: uuid, row count, first/last close | 1.9 KB |
| `data/portfolio.json` | the **synthetic** portfolio: inception, benchmark, flows, trades | 1.5 KB |

That is about 290 KB in total.

- **Closes are used as stored.** They carry many decimals (AAPL
  246.74852 on 13 Oct 2025), which suggests they are adjusted closes. The
  starter does not add dividends separately; check the series' adjustment
  before relying on the returns.
- **Window:** AAPL, MSFT and NVDA closes start on 13 Oct 2025 (XLK and SPY
  go back further), so the recorder saves 13 Oct 2025 to the last close for
  all five. All five series have the same 289 dates; a test checks this.
- **Message lines:** `{"asOf":"2026-12-04T00:00:00Z","price":"728.080017","proto":"CAsS…"}`.
  `proto` is the data (the bytes the live service returned, base64); the
  other fields are a readable summary, and a test checks that they agree.

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

The recorder sends `closes.ts`'s own request builders to the two services,
saves the messages unchanged and stops on a truncated or warned response.
It does not touch `data/portfolio.json`.

## Mocked RPCs

Both are served on one port; any other RPC gets `UNIMPLEMENTED`. The
semantics are copied unchanged from `fx-forwards/` / `sigma-moves/`, which
follow ledger-service and price-service-rust (see the sigma-moves README).

- **`fintekkers.services.security_service.Security/Search`:** `IDENTIFIER
  EQUALS` (`EXCH_TICKER` here), filters ANDed, the latest version of each
  security as of `as_of`; no filter and no UUIDs gets `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`:** `SECURITY_ID` and
  `AS_OF` filters; `as_of`, `date_range` and `horizon` bounds, inclusive;
  newest first; `limit` (unset gives 1,000 rows and the default-limit
  warning, above 10,000 is clamped); `truncated` / `row_cap`; an
  unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.
- `data/portfolio.json` is not gRPC data: the page's server load
  (`web/src/lib/server/performance.ts`) reads it from `data/`.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **42 tests pass** with the guard loaded:
  performance 20, page-load 3, services 14, offline guard 5.
- **`npm run test:offline`:** 42 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** svelte-check, 0 errors and 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**;
  - the page showed $129,667.65 on 4 Dec 2026, TWR +9.13% vs SPY +10.99%,
    MWR +8.32%, the table above, and both chart lines (289 points each);
  - picking 28 Nov 2025 ran QTD and YTD from inception (marked `*`), all
    +1.06% vs SPY +3.07%.
- **Worked by hand:** a four-day toy portfolio in `performance.test.ts`
  (+10%, −10% with a deposit, +10%: TWR 8.9%), and XIRR on one-year flows
  (10%, and 1.1^(365/366) − 1 over a leap year).
- **Second implementation:** a separate Python script computed the
  portfolio's value with its own replay, TWR **between flows** (sub-period
  linking, not daily), and XIRR by bisection on the annual rate. Its end
  value (129,667.65) and every period's TWR, SPY and MWR matched the page
  to 6 decimal places; the test pins those figures.
