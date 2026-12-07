# portfolio-optimizer

A standalone, offline **starter project** for long-only mean-variance
portfolios: annualised mean returns and covariance from a chosen window of
daily closes, then the minimum-variance portfolio, the maximum-Sharpe
portfolio (SOFR as the risk-free rate) and the efficient frontier, all with
a weight cap. The page draws the frontier with every asset plotted and shows
the selected portfolio's weights. It is not a copy of a live fintekkers.org
page. It is a starting point that follows the same layout and rules as the
other folders: recorded data, a mock gRPC backend, and a SvelteKit page,
with no database and no network access at run or test time.

The logic is deliberately small: plain functions in
`web/src/lib/opt/optimizer.ts`, with an **"Extend here"** note saying what a
real implementation would add. There are no numerical packages: the
quadratic programmes are solved in plain TypeScript in the same file.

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
| Web app (the page) | http://127.0.0.1:5204/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50081 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

On the page:

- **Asset toggles** pick which of the six series go in (at least two).
- **Window toggles** pick how many daily returns feed the estimates:
  6M = 126, 1Y = 252 (the default), 2Y = 504, or All.
- **Cap toggles** limit every weight to 100%, 50%, 40%, 30% or 25%. A cap
  too low for the number of assets (for example 25% on three) is reported
  instead of solved.
- A **summary** gives the dates covered and the risk-free rate. When a short
  series limits the window, the page says which series and from when.
- The **frontier chart** plots annualised volatility against annualised
  mean return: the efficient frontier (30 points evenly spaced in return),
  each asset, the minimum-variance portfolio (diamond), the maximum-Sharpe
  portfolio (star) and the capital market line through it (dashed).
- **Min variance / Max Sharpe / On frontier** picks the portfolio for the
  **weights table**. "On frontier" adds a slider over the frontier points.
  The table gives each asset's weight, mean return, volatility and Sharpe
  ratio, and the portfolio's totals.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (estimates, projection, solver against closed forms, caps, frontier, chart spec), the mock services (in-process), reads over loopback gRPC (the services and the page's server load) with figures checked against an independent Python computation, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. `RECORD_OUT=dir` writes somewhere else. |

## The starter logic (`web/src/lib/opt/`)

| File | What it does |
| --- | --- |
| `optimizer.ts` | `alignCloses`, `simpleReturns`, `estimate` (annualised μ and Σ), `sofrToAnnual`, `portfolioStats`, `capsFor`, `projectCappedSimplex`, `solveLinear`, `polish`, `solve`, `minVariance`, `maxReturn`, `forTarget`, `frontier`, `maxSharpe`, `polishSharpe`, `twoAssetMinVarianceWeight`; `WINDOWS`, `PERIODS_PER_YEAR` (252). |
| `charts.ts` | The frontier chart's Plotly spec, as plain data. |
| `types.ts`, `format.ts` | Shared types and display helpers. |

**Method and simplifications:**

- **Alignment.** Only dates on which every chosen series has a close are
  used (listwise), so Σ is a proper covariance matrix. BTCUSD trades every
  day, so its Friday-to-Monday move becomes one return on Monday. Adding
  AAPL or NVDA, which start on 13 Oct 2025, cuts every series to their 288
  returns.
- **Estimates.** Simple daily returns P_t / P_{t−1} − 1. Mean × 252 and the
  sample covariance (n − 1) × 252. These are raw sample estimates: a
  year's mean return is very noisy, so the "optimal" weights swing with the
  window. That is the classic weakness of mean-variance, and the page says
  so.
- **Constraints.** Long-only and fully invested: Σw = 1, 0 ≤ w_i ≤ cap.
  One cap for every asset on the page; the functions take per-asset caps.
- **Solver.** Every portfolio comes from one problem: minimise
  ½ wᵀΣw − t μᵀw over the capped simplex.
  - t = 0 is the **minimum-variance** portfolio.
  - Accelerated projected gradient (FISTA with gradient restart, step
    1/‖Σ‖_F) finds which weights sit at 0 or at their cap. The projection
    onto the capped simplex is exact (a breakpoint search).
  - `polish` then solves the KKT system on that active set and accepts the
    answer only if every KKT condition holds, so results are exact to
    machine precision, not just "converged".
  - **Frontier:** 30 target returns evenly spaced from the minimum-variance
    return to the maximum-return portfolio (fill the best assets up to
    their caps). Each target is reached by bisection on t, since μᵀw(t) is
    non-decreasing in t.
  - **Maximum Sharpe:** along the frontier the Sharpe ratio rises then
    falls (the tangent from (0, rf) to a concave curve). A coarse scan over
    t brackets the peak, golden-section search narrows it, and
    `polishSharpe` finishes in closed form on the face it found (the Sharpe
    ratio is flat at its peak, so the search alone pins weights only to
    about 1e-8). If no asset beats the risk-free rate there is no
    maximum-Sharpe portfolio, and the page says so.
- **Risk-free rate.** The latest recorded SOFR fixing (3.91% on 4 Dec
  2026), ACT/360 simple, × 365/360 = 3.964% a year, used as a flat rate.
- **Not included:** shrinkage covariance (Ledoit-Wolf), Black-Litterman or
  other shrunk expected returns, per-asset floors, group or sector limits,
  turnover and transaction costs, a critical-line algorithm for exact
  corner portfolios, a general QP solver for large universes, and
  resampled frontiers. These are listed under "Extend here" in
  `optimizer.ts`.

## Offline: enforced, not just documented

The setup is the same as in `correlation-matrix/` and `sigma-moves/`.

- **Guard:** `shared/offline-guard.mjs` (copied unchanged) patches
  `net.Socket#connect`, `dns.lookup`, `dns.promises.lookup`, every
  `dns.resolve*` and `fetch`. Anything other than 127.0.0.0/8, ::1 or
  localhost throws `OfflineViolation`. It is loaded:
  - by vitest (`setupFiles`);
  - in both processes `npm run dev` starts (`NODE_OPTIONS=--import`);
  - by the mock server itself.

  `mock-services/test/offline-guard.test.ts` checks that the guard works.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  runs the suite in a loopback-only namespace. It tries `unshare -rn`
  first. On the FinTekkers box, unprivileged user namespaces are blocked by
  AppArmor, so it falls back to `sudo -n unshare -n` and then drops back to
  the calling user.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The IBM Plex fonts come from `@fontsource/*` and Plotly from
    `plotly.js-dist`, all in `node_modules`.
  - There are no CDNs, analytics or Google Fonts.
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (copied unchanged)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (copied unchanged)
  src/server.ts    grpc-js wiring (copied; default port 50081)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/opt/     the starter logic (pure functions, see above)
  src/lib/server/  closes.ts (gRPC reads), optimizer.ts (the server load)
  src/components/  PlotlyChart.svelte (copied; only its import path changed)
  src/tests/       optimizer and page-load tests
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder (reproduces data/ byte for byte)
  check_figures.py the independent Python check of the figures
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json` (the same version as the other projects). mock-services, web and the recorder all load it through `shared/ledger.ts`. |
| `correlation-matrix/` (this repo): layout, `shared/`, `mock-services/`, `closes.ts`, the recorder, scripts, `PlotlyChart.svelte`, page styling, and the ticker data | as in the repo on 7 Dec 2026 |
| `sofr-compounding/` (this repo): the SOFR security line and fixings | as in the repo on 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

Changes from the copies:

- **`closes.ts`:** the default address is 50081, and `Close` comes from
  `$lib/opt/types`.
- **`server.ts`, `dev.mjs`, `vite.config.ts`:** the ports are 50081 and
  5204.
- **`record.ts`:** correlation-matrix's, plus the SOFR series (SERIES_ID
  `SOFR`, 4 Nov → 5 Dec 2026) and a `RECORD_OUT` option.
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`, `PlotlyChart.svelte`:** unchanged apart from header
  comments (and `PlotlyChart.svelte`'s `$lib/opt` import path).

## Data

All the data is copied byte for byte from two other MockRepos projects,
which recorded it on 7 Dec 2026 through their `scripts/record.ts` over gRPC
(ledger-service on 127.0.0.1:8082, price-service on 127.0.0.1:8083, no
broker, no key). This project's own recorder, run against the live services
on 7 Dec 2026, reproduced every file byte for byte.

| File | Contents | Source | Size |
| --- | --- | --- | --- |
| `data/securities.jsonl` | one `SecurityProto` per ticker, found by `EXCH_TICKER`: SPY, XLK, TQQQ (ETF, product type 23), BTCUSD (50), AAPL and NVDA (equity, 20); then the SOFR series, found by `SERIES_ID` (35) | correlation-matrix; sofr-compounding (last line) | 3.2 KB |
| `data/prices/SPY.jsonl`, `XLK.jsonl`, `TQQQ.jsonl` | 755 `PriceProto` daily closes each, 2023-12-01 → 2026-12-04, oldest first | correlation-matrix | 148 KB each |
| `data/prices/BTCUSD.jsonl` | 1,101 daily closes (weekends included), 2023-12-01 → 2026-12-05 | correlation-matrix | 218 KB |
| `data/prices/AAPL.jsonl`, `NVDA.jsonl` | 289 daily closes each, 2025-10-13 → 2026-12-04 (FinTekkers' single-stock history starts on 13 Oct 2025) | correlation-matrix | 57 KB each |
| `data/prices/SOFR.jsonl` | the last 21 SOFR fixings, 2026-11-04 → 2026-12-04 (3.91% on the last); the page uses the latest | sofr-compounding (last 21 lines) | 4.6 KB |
| `data/index.json` | where it came from, the window, and per series: uuid, row count, first and last value | | 3.2 KB |

That is about 790 KB in total.

- **The closes are as FinTekkers stores them.** They look
  dividend-adjusted (SPY's 1 Dec 2023 close is 442.76).
- **Message lines.** Each line is one message:
  `{"asOf":"2026-12-04T00:00:00Z","price":"728.080017","proto":"CAsS…"}`.
  `proto` is the data: the bytes the live service returned, base64. The
  other fields are a readable summary, and a test checks that they agree
  with `proto`.
- There is no synthetic or illustrative data in this project.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

The recorder sends `closes.ts`'s own request builders to the two services
for the fixed windows. It saves the messages unchanged and stops on a
truncated or warned response.

## Mocked RPCs

Both RPCs are served on one port. Unimplemented RPCs return
`UNIMPLEMENTED`. The semantics are copied from `sigma-moves/`, which
follows ledger-service and price-service-rust. See that README for the
details.

- **`fintekkers.services.security_service.Security/Search`:**
  - filters are ANDed;
  - the page uses `IDENTIFIER EQUALS` with `EXCH_TICKER` (tickers) and
    `SERIES_ID` (SOFR);
  - it returns the latest version of each security as of `as_of`;
  - a request with no filter and no UUIDs gets `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - bounds: `as_of`, `date_range` and `horizon`, all inclusive;
  - newest first;
  - `limit`: unset gives 1,000 rows with the default-limit warning;
    values above 10,000 are clamped silently;
  - `truncated` / `row_cap` are set when more rows matched;
  - an unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **52 tests pass**, with the guard loaded:
  - optimizer 20, page-load 11;
  - services 16, offline guard 5.
- **`npm run test:offline`:** 52 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**, and the chart rendered;
  - the default view (all six, 1Y, no cap) showed 252 returns from 4 Dec
    2025 to 4 Dec 2026, risk-free 3.96%, and the maximum-Sharpe portfolio
    20.9% XLK / 79.1% AAPL (return 21.52%, volatility 21.92%, Sharpe
    0.80); the cap, portfolio and asset toggles all updated the table, and
    a 25% cap on three assets showed the "cannot add up to 100%" note;
  - at 390 px wide the page did not scroll sideways.
- **Independent check:** `python3 scripts/check_figures.py data` is a
  plain-Python reimplementation with a different method. It reads the
  summary prices, estimates with `statistics.covariance`, and finds each
  portfolio by enumerating every face of the capped simplex (each asset at
  0, at its cap, or free), solving the stationary point on each face in
  closed form and keeping the best feasible one. `page-load.test.ts`
  agrees with it to 1e-9:

  | Assets, window, cap | Minimum variance | Maximum Sharpe (Sharpe) |
  | --- | --- | --- |
  | all six, 1Y, 100% | SPY 83.27%, AAPL 16.73% (vol 14.50%) | XLK 20.95%, AAPL 79.05% (0.8008) |
  | all six, 1Y, 40% | SPY 40%, XLK 14.32%, BTCUSD 5.68%, AAPL 40% | SPY 40%, XLK 20%, AAPL 40% (0.6742) |
  | SPY, XLK, TQQQ, BTCUSD, All (754), 100% | SPY 100% | SPY 100% (0.8734) |
  | SPY, XLK, TQQQ, BTCUSD, All, 40% | SPY 40%, XLK 40%, BTCUSD 20% | SPY 40%, XLK 40%, TQQQ 15.51%, BTCUSD 4.49% (0.7447) |

- **Two assets against the closed form:** for XLK/BTCUSD (754 returns) the
  minimum-variance weight (σ₂² − σ₁₂)/(σ₁² + σ₂² − 2σ₁₂) = 87.40% XLK and
  the tangency weight from Σ⁻¹(μ − rf) = 97.49% XLK; the solver matches
  both to 1e-12. AAPL/NVDA gives 84.51% AAPL at minimum variance, and the
  unconstrained tangency weight 1.22 is clipped to AAPL alone.
- **Optimality without the solver:** on the default view, no transfer of
  0.1% or 1e-6 between two assets lowers the minimum-variance portfolio's
  volatility or raises the maximum-Sharpe portfolio's Sharpe ratio.
- **Small cases worked by hand** are in `optimizer.test.ts`: the n − 1
  covariance, the capped-simplex projection, the two-asset closed form
  (0.75) with and without clipping and capping, inverse-variance and
  (μ − rf)/σ² weights for uncorrelated assets, the greedy maximum-return
  portfolio, frontier spacing, and the capital market line passing through
  the tangency portfolio.
