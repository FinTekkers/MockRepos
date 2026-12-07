# realized-vol

A standalone, offline **starter project** for realized volatility: rolling
close-to-close volatility over 20, 60 and 120 days, an EWMA estimate
(λ = 0.94) and a volatility cone for SPY, XLK, TQQQ and BTCUSD, with a
page. It is not a copy of a live fintekkers.org page. It is a starting
point that follows the same layout and rules as the other folders:
recorded data, a mock gRPC backend, and a SvelteKit page, with no database
and no network access at run or test time.

The logic is deliberately small: plain functions in
`web/src/lib/vol/vol.ts`, with an **"Extend here"** note saying what a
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
| Web app (the page) | http://127.0.0.1:5195/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50072 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page shows, for the ticker chosen with the toggle:

- a **summary**: the latest 20, 60 and 120-day volatility and the EWMA,
  the number of returns, and the full-sample volatility;
- a **rolling volatility chart**: the three windows (three blues with
  different dashes) and the EWMA overlay (solid ink);
- a **volatility cone**: min, 25th percentile, median, 75th percentile and
  max of the rolling volatility for windows of 10, 20, 60, 120 and 250
  returns, with the latest value of each, as a chart and a table.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (vol maths, chart specs), the mock services (in-process), reads over loopback gRPC (the services and the page's server load), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/vol/`)

| File | What it does |
| --- | --- |
| `vol.ts` | `periodsPerYear`, `logReturns`, `sampleStdev`, `rollingVol`, `ewmaVol`, `quantile`, `volCone`, and `computeVol`, the page's view model. |
| `charts.ts` | The two Plotly specs (rolling + EWMA, cone) as plain data. |
| `types.ts`, `format.ts` | Shared types and display helpers (`format.ts` from var-calculator). |

**Method and simplifications:**

- **Returns.** Close-to-close log returns, r_t = ln(C_t / C_{t−1}), dated
  by the later close. Each ticker uses its own dates (no alignment across
  tickers). The closes are as FinTekkers stores them; they look
  dividend-adjusted (see var-calculator's README).
- **Annualisation.** σ_annual = σ_daily·√P. **P = 252** for SPY, XLK and
  TQQQ (one close per exchange trading day) and **P = 365** for BTCUSD,
  which has a close every calendar day, weekends included. Each return
  counts as one period, whatever the calendar gap (a Friday-to-Monday ETF
  return is one period, not three).
- **Rolling volatility.** For window N, the sample standard deviation
  (n − 1, mean subtracted) of the last N returns up to and including the
  day, × √P. The first point is dated at the N-th return.
- **EWMA.** RiskMetrics, zero mean: v_t = λ·v_{t−1} + (1 − λ)·r_t², the
  variance after seeing day t's return, with **λ = 0.94**. Seeded with the
  mean of r² over the first 20 returns; σ_t = √(v_t·P). Unlike the rolling
  estimator it does not subtract the mean (standard for EWMA; the daily
  mean is small next to the daily stdev).
- **Cone.** For each window length, every overlapping rolling volatility
  over the full history (about three years), summarised by min, quartiles
  (linear interpolation between order statistics, Hyndman-Fan type 7,
  numpy's default), median, max and the latest. Overlapping windows are not
  independent, so the cone describes the history; it is not a confidence
  interval.
- **Not included:** range-based estimators (Parkinson, Garman-Klass,
  Yang-Zhang; FinTekkers has closes only here), GARCH, forecasts, implied
  vs realized comparisons, small-sample bias corrections. These are listed
  under "Extend here" in `vol.ts`.

## Offline: enforced, not just documented

The setup is the same as in `var-calculator/` (and `sigma-moves/`).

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
- **Nothing phones home:** `.npmrc` turns off npm's update notifier,
  funding and audit calls; the IBM Plex fonts come from `@fontsource/*` and
  Plotly from `plotly.js-dist`, all in `node_modules`; there are no CDNs,
  analytics or Google Fonts; the servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions
  src/server.ts    grpc-js wiring (default port 50072)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/vol/     the starter logic (pure functions, see above)
  src/lib/server/  closes.ts (gRPC reads), vol.ts (the server load)
  src/components/  PlotlyChart.svelte
  src/tests/       vol and page-load tests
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
| `var-calculator/` (this repo): layout, `shared/`, `mock-services/` and its tests, `closes.ts`, `PlotlyChart.svelte`, `format.ts`, scripts, styling, **and `data/`** | as in the repo on 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, recorded 7 Dec 2026 (by var-calculator's recorder) |

Changes from the var-calculator copies:

- **Ports:** 50072 (`server.ts`, `closes.ts`, `dev.mjs`) and 5195
  (`vite.config.ts`, `dev.mjs`).
- **`closes.ts`:** `Close` comes from `$lib/vol/types`.
- **`lib/server/vol.ts`:** var-calculator's `var.ts` without the
  portfolio; it loads the four tickers and attaches each one's
  annualisation.
- **`services.test.ts`:** the portfolio test was dropped.
- **`record.ts`:** imports `TICKERS` from `lib/server/vol`.
- **`PlotlyChart.svelte`:** `PlotSpec` from `$lib/vol/charts`.
- **`app.html`:** an empty `data:` favicon, so the browser does not
  request `/favicon.ico` (a 404 console error otherwise).
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`:** unchanged apart from header comments.

## Data

**Copied from `var-calculator/data/`** on 7 Dec 2026: `securities.jsonl`
and `prices/*.jsonl` are byte-for-byte identical to that project's files;
`index.json` is var-calculator's with one `copiedFrom` field added. That
data was recorded on 7 Dec 2026, 19:57 UTC, through `scripts/record.ts`
over gRPC (ledger-service 127.0.0.1:8082, price-service 127.0.0.1:8083),
for the fixed window 1 Dec 2023 to 5 Dec 2026. This project keeps its own
copy, so it does not depend on var-calculator.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | one `SecurityProto` per ticker, found by `EXCH_TICKER`: SPY, XLK, TQQQ (ETF, product type 23) and BTCUSD (50) | 1.8 KB |
| `data/prices/SPY.jsonl`, `XLK.jsonl`, `TQQQ.jsonl` | 755 `PriceProto` daily closes each, 2023-12-01 → 2026-12-04, oldest first | 148 KB each |
| `data/prices/BTCUSD.jsonl` | 1,101 daily closes (weekends included), 2023-12-01 → 2026-12-05 | 218 KB |
| `data/index.json` | where it came from, when and where it was recorded, the window, and per ticker: uuid, row count, first and last close | 1.9 KB |

About 665 KB in total. Each line is
`{"asOf":"2026-12-04T00:00:00Z","price":"728.080017","proto":"CAsS…"}`:
`proto` is the data (the bytes the live service returned, base64), the
other fields are a readable summary, and a test checks they agree.

Re-recording (on the FinTekkers box only):

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

It overwrites `data/index.json` without the `copiedFrom` field.

## Mocked RPCs

Both RPCs are served on one port; unimplemented RPCs return
`UNIMPLEMENTED`. The semantics are var-calculator's (from `sigma-moves/`,
which follows ledger-service and price-service-rust; see that README).

- **`fintekkers.services.security_service.Security/Search`:** filters are
  ANDed; the page uses `IDENTIFIER EQUALS` with `EXCH_TICKER`; it returns
  the latest version of each security as of `as_of`; a request with no
  filter and no UUIDs gets `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`:** filters
  `SECURITY_ID` and `AS_OF`; `as_of`, `date_range` and `horizon` bounds, all
  inclusive; newest first; `limit` unset gives 1,000 rows with the
  default-limit warning (so BTCUSD's 1,101 rows are truncated), values
  above 10,000 are clamped silently; `truncated` / `row_cap` are set when
  more rows matched; an unsupported filter gets `INVALID_ARGUMENT` or
  `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **42 tests pass**, with the guard loaded:
  vol 17, page-load 6, services 14, offline guard 5.
- **`npm run test:offline`:** 42 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed, as expected; headless Chromium loaded the page with **0
  non-loopback requests, 0 failed requests and 0 console errors**, and both
  charts rendered. SPY showed 20d 27.7% · 60d 20.5% · 120d 16.7% · EWMA
  25.1%; after switching, BTCUSD showed 20d 81.8% · 60d 58.6% · 120d 53.1%
  · EWMA 94.7%.
- **Independent check:** `python3 scripts/check_figures.py data` is a
  plain-Python reimplementation (`statistics.stdev`,
  `statistics.quantiles(method="inclusive")`, its own EWMA loop) over the
  summary prices. `page-load.test.ts` agrees with it to 1e-9:

  | As of | 20d | 60d | 120d | EWMA | Full sample |
  | --- | --- | --- | --- | --- | --- |
  | SPY, 4 Dec 2026 (×√252) | 27.6527% | 20.4772% | 16.6592% | 25.1499% | 15.8899% |
  | XLK, 4 Dec 2026 (×√252) | 54.2194% | 41.1197% | 35.8960% | 50.6455% | 27.1704% |
  | TQQQ, 4 Dec 2026 (×√252) | 121.6621% | 95.0626% | 80.9855% | 114.5230% | 64.6234% |
  | BTCUSD, 5 Dec 2026 (×√365) | 81.8028% | 58.6141% | 53.0850% | 94.6516% | 48.1955% |

  SPY's 20-day cone: 735 windows, min 5.41%, quartiles 9.97% / 12.09% /
  14.74%, max 53.74%. The recent highs reflect large moves in the recorded
  closes in November 2026 (e.g. SPY −3.7% on 20 Nov and +4.6% on 23 Nov).
- **Small cases worked by hand** are in `vol.test.ts`: log returns,
  sample stdev, ±1% alternating returns, zero vol for constant returns,
  the EWMA recursion step by step, the λ decay after a shock, type-7
  quantiles and cone ordering.
