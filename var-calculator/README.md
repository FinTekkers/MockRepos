# var-calculator

A standalone, offline **starter project** for value at risk: one-day
historical and parametric VaR, expected shortfall, 10-day scaling and a
simple exceptions backtest for a small portfolio, with a page. It is not a
copy of a live fintekkers.org page. It is a starting point that follows the
same layout and rules as the other folders: recorded data, a mock gRPC
backend, and a SvelteKit page, with no database and no network access at
run or test time.

The logic is deliberately small: plain functions in
`web/src/lib/var/risk.ts`, with an **"Extend here"** note saying what a
real implementation would add.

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
| Web app (the page) | http://127.0.0.1:5188/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50065 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page shows:

- the **holdings** (illustrative), valued at the last common close, with
  editable quantities and a reset button;
- a **VaR table**: historical VaR and ES, parametric VaR and ES at 95% and
  99%, and the 10-day VaRs by √10 scaling;
- a lookback toggle (1Y = 250 returns, 2Y = 500, All = 754);
- a **histogram** of daily P&L on today's holdings with the 95% and 99%
  historical VaR marked;
- a **backtest**: daily P&L against a rolling 250-day historical VaR at 95%
  and 99%, the exception counts against the expected number, the Basel
  traffic-light zone for the last 250 days at 99%, and a table of the 99%
  exceptions.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (risk maths, chart specs), the mock services (in-process), reads over loopback gRPC (the services and the page's server load), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/var/`)

| File | What it does |
| --- | --- |
| `risk.ts` | `alignCloses`, `simpleReturns`, `positions`, `portfolioPnl`, `tailCount`, `historicalRisk`, `parametricRisk` (with `covarianceMatrix`, `normInv`, `normPdf`), `scaleToHorizon`, `backtest`, `baselZone`, and `computeRisk`, the page's view model. |
| `charts.ts` | The two Plotly specs (histogram, backtest) as plain data. |
| `types.ts`, `format.ts` | Shared types and display helpers. |

**Method and simplifications:**

- **Alignment.** Only dates on which every holding has a close are used.
  BTCUSD trades every day, so its Friday-to-Monday move becomes one
  return on Monday.
- **Returns and P&L.** Simple daily returns. Today's position values are
  applied to every historical day: P&L_t = Σ value_i · r_i,t
  (constant holdings, no intraday or rebalancing effects).
- **Historical VaR and ES.** Over n days at confidence c, the tail is the
  k = ceil(n·(1 − c)) worst days. VaR is the loss on the k-th worst day
  and ES is the average loss over those k days. With all 754 days, k is 38
  at 95% and 8 at 99%. Other quantile conventions (interpolated, k + 1)
  give slightly different numbers.
- **Parametric VaR and ES.** Normal returns with the sample covariance
  matrix (n − 1): σ² = vᵀΣv for position values v, μ = Σ v_i·mean(r_i).
  VaR = z·σ − μ and ES = σ·φ(z)/(1 − c) − μ, with z from an inverse-normal
  approximation (Acklam, error below 1.2e-9). Including μ lowers the VaR
  slightly. σ equals the standard deviation of the P&L series, and a test
  checks this.
- **10-day.** The 1-day VaR × √10. This assumes independent, identically
  distributed returns, which fat tails and volatility clustering break.
- **Backtest.** For each day after the first 250, VaR comes from the 250
  days before it (historical method, today's holdings) and an exception is
  a loss larger than that VaR. The expected count is days × (1 − c). The
  Basel zone uses the last 250 days at 99%: 0–4 is green, 5–9 yellow and
  10 or more red. The backtest always uses the full history, whatever the
  lookback.
- **Not included:** EWMA or GARCH volatility, Monte Carlo, Cornish-Fisher,
  a Kupiec or Christoffersen test, component or marginal VaR, FX (all
  holdings are in USD). These are listed under "Extend here" in `risk.ts`.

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
data/            recorded ledger-models messages + the illustrative portfolio (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (copied from sigma-moves)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (copied from sigma-moves)
  src/server.ts    grpc-js wiring (copied; default port 50065)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/var/     the starter logic (pure functions, see above)
  src/lib/server/  closes.ts (gRPC reads, from fx-forwards), var.ts (the server load)
  src/components/  PlotlyChart.svelte (from tech-vs-sp500, without the zoom refit)
  src/tests/       risk and page-load tests
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
  check_figures.py the independent Python check of the page's figures
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json` (the same version as the other projects). mock-services, web and the recorder all load it through `shared/ledger.ts`. |
| `fx-forwards/` and `sigma-moves/` (this repo): layout, `shared/`, `mock-services/`, `closes.ts`, scripts, styling | as in the repo on 7 Dec 2026 |
| `tech-vs-sp500/`: `PlotlyChart.svelte`, chart tokens | as in the repo on 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

Changes from the copies:

- **`closes.ts`:** the default address is 50065, and `Close` comes from
  `$lib/var/types`.
- **`server.ts`, `dev.mjs`, `vite.config.ts`:** the ports are 50065 and
  5188.
- **`PlotlyChart.svelte`:** the y-axis refit on zoom and range buttons were
  removed, and a `height` prop was added.
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`:** unchanged apart from header comments.

## Data

The data was recorded on 7 Dec 2026, 19:57 UTC, through `scripts/record.ts`
over gRPC: ledger-service on 127.0.0.1:8082 and price-service on
127.0.0.1:8083, with no broker and no key. The window is fixed, from 1 Dec
2023 to 5 Dec 2026.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | one `SecurityProto` per ticker, found by `EXCH_TICKER`: SPY, XLK, TQQQ (ETF, product type 23) and BTCUSD (50) | 1.8 KB |
| `data/prices/SPY.jsonl`, `XLK.jsonl`, `TQQQ.jsonl` | 755 `PriceProto` daily closes each, 2023-12-01 → 2026-12-04, oldest first | 148 KB each |
| `data/prices/BTCUSD.jsonl` | 1,101 daily closes (weekends included), 2023-12-01 → 2026-12-05 | 218 KB |
| `data/index.json` | when and where it was recorded, the window, and per ticker: uuid, row count, first and last close | 1.7 KB |
| `data/portfolio.json` | **illustrative** holdings (see below) | 0.5 KB |

That is about 665 KB in total.

- **Which tickers.** FinTekkers has about three years of daily closes for
  SPY, XLK, TQQQ and BTCUSD. QQQ is not in FinTekkers. Single stocks such
  as AAPL, MSFT and NVDA only start on 13 Oct 2025, about 14 months, so
  they were left out to keep the full three years aligned.
- **The closes are as FinTekkers stores them.** The recorder does not
  change them. They look dividend-adjusted: SPY's 1 Dec 2023 close is
  442.76, below the unadjusted ~459.
- **Message lines.** Each line is one message:
  `{"asOf":"2026-12-04T00:00:00Z","price":"728.080017","proto":"CAsS…"}`.
  `proto` is the data: the bytes the live service returned, base64. The
  other fields are a readable summary, and a test checks that they agree
  with `proto`.

### Illustrative portfolio (not real holdings)

`data/portfolio.json` holds round, hand-picked quantities (SPY 1,000,
XLK 2,000, TQQQ 3,000, BTCUSD 2) so that the VaR maths has a book. **They
are illustrative.** They are not anyone's positions and not FinTekkers
data, and the file says so in its `illustrative` and `note` fields. The
prices the VaR uses are recorded market data. On the page you can edit the
quantities; the file is not changed.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

The recorder sends `closes.ts`'s own request builders to the two services
for the fixed window. It saves the messages unchanged and stops on a
truncated or warned response. It does not touch `data/portfolio.json`.

## Mocked RPCs

Both RPCs are served on one port. Unimplemented RPCs return
`UNIMPLEMENTED`. The semantics are copied from `sigma-moves/`, which
follows ledger-service and price-service-rust. See that README for the
details.

- **`fintekkers.services.security_service.Security/Search`:**
  - filters are ANDed;
  - the page uses `IDENTIFIER EQUALS` with `EXCH_TICKER`;
  - it returns the latest version of each security as of `as_of`;
  - a request with no filter and no UUIDs gets `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - bounds: `as_of`, `date_range` and `horizon`, all inclusive;
  - newest first;
  - `limit`: unset gives 1,000 rows with the default-limit warning (so
    BTCUSD's 1,101 rows are truncated); values above 10,000 are clamped
    silently;
  - `truncated` / `row_cap` are set when more rows matched;
  - an unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.
- The portfolio is not gRPC data. The page's server load
  (`web/src/lib/server/var.ts`) reads it from `data/`.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **48 tests pass**, with the guard loaded:
  - risk 21, page-load 7;
  - services 15, offline guard 5.
- **`npm run test:offline`:** 48 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**, and both charts rendered;
  - the page showed a 99% 1-day historical VaR of $55,799 on $1,288,587
    (4.33%). The 1Y lookback gave $65,472, and setting TQQQ to 0 gave
    $44,313 on $1,140,417.
- **Independent check:** `python3 scripts/check_figures.py data` is a
  plain-Python reimplementation. It reads the summary prices and uses
  `statistics.covariance` and `NormalDist`. It agrees with
  `page-load.test.ts` to the cent, for all 754 days:

  | | 95% | 99% |
  | --- | --- | --- |
  | Historical VaR / ES | 30,407.67 / 45,698.73 (k = 38) | 55,799.20 / 73,497.99 (k = 8) |
  | Parametric VaR / ES (μ 1,155.10, σ 19,690.37) | 31,232.68 / 39,460.48 | 44,651.55 / 51,323.95 |
  | 10-day VaR, historical / parametric | 96,157.49 / 98,766.39 | 176,452.56 / 141,200.60 |
  | Backtest exceptions (504 days) | 29 (expected 25.2) | 10 (expected 5.04) |

  In the last 250 days at 99% there were 5 exceptions: the yellow zone.
- **Small cases worked by hand** are in `risk.test.ts`: tail counts,
  VaR and ES on −50…49, covariance, a perfect hedge, σ = stdev(P&L), and a
  7-day backtest.
