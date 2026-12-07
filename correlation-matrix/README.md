# correlation-matrix

A standalone, offline **starter project** for return correlations: aligned
daily log returns, a Pearson correlation matrix over a chosen window, and
the rolling 60-day correlation of any two series, with a page showing a
heatmap and a rolling chart. It is not a copy of a live fintekkers.org
page. It is a starting point that follows the same layout and rules as the
other folders: recorded data, a mock gRPC backend, and a SvelteKit page,
with no database and no network access at run or test time.

The logic is deliberately small: plain functions in
`web/src/lib/corr/correlation.ts`, with an **"Extend here"** note saying
what a real implementation would add.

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
| Web app (the page) | http://127.0.0.1:5189/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50066 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

On the page:

- **Series toggles** pick which of the six series go into the matrix.
- **Window toggles** pick how many returns it covers: 3M = 63, 6M = 126,
  1Y = 252 (the default), 2Y = 504, or All.
- A **summary** gives the dates covered and the most and least correlated
  pairs. When a short series limits the window, the page says which series
  and from when.
- The **heatmap** uses a fixed diverging scale from −1 (blue) through 0
  (grey) to +1 (red). Every cell is labelled, and the same numbers are in
  a table below it.
- The **rolling chart** shows the 60-day correlation of any two series,
  with the pair's whole-history correlation as a dashed reference line.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (alignment, returns, Pearson, matrix, rolling, chart specs), the mock services (in-process), reads over loopback gRPC (the services and the page's server load), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/corr/`)

| File | What it does |
| --- | --- |
| `correlation.ts` | `alignCloses`, `logReturns`, `pearson`, `correlationMatrix`, `rollingCorrelation`, `rankedPairs`; `WINDOWS`, `ROLLING_WINDOW` (60). |
| `charts.ts` | The heatmap and rolling-line Plotly specs, as plain data, and the diverging colour scale. |
| `types.ts`, `format.ts` | Shared types and display helpers. |

**Method and simplifications:**

- **Alignment.** Only dates on which every chosen series has a close are
  used. BTCUSD trades every day, so its Friday-to-Monday move becomes one
  return on Monday, like the equities.
- **Returns.** Daily log returns, ln(P_t / P_{t−1}), between consecutive
  common dates.
- **Matrix.** Pearson correlation over the last *window* common returns.
  The same dates are used for every pair (listwise), so the result is a
  proper, positive semi-definite correlation matrix. The cost is that
  adding AAPL or NVDA, which start on 13 Oct 2025, cuts every pair to
  their history: 288 returns.
- **Rolling.** For a pair, each value is the Pearson correlation of the
  60 returns ending on that date. It uses only the two series' own common
  dates, so it is independent of the matrix selection.
- **Closing times differ.** BTCUSD's daily close is not taken at the US
  equity close, so its daily correlations with equities are understated.
  Weekly returns would reduce this effect.
- **Not included:** pairwise-complete matrices, Spearman or Kendall rank
  correlation, EWMA correlation, confidence intervals (Fisher z), and
  clustering to order the heatmap. These are listed under "Extend here"
  in `correlation.ts`.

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
data/            recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (copied from sigma-moves)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (copied from sigma-moves)
  src/server.ts    grpc-js wiring (copied; default port 50066)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/corr/    the starter logic (pure functions, see above)
  src/lib/server/  closes.ts (gRPC reads, from fx-forwards), corr.ts (the server load)
  src/components/  PlotlyChart.svelte (from tech-vs-sp500, without the zoom refit)
  src/tests/       correlation and page-load tests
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
| `var-calculator/`, `fx-forwards/`, `sigma-moves/` (this repo): layout, `shared/`, `mock-services/`, `closes.ts`, the recorder, scripts, styling | as in the repo on 7 Dec 2026 |
| `tech-vs-sp500/`: `PlotlyChart.svelte`, chart tokens | as in the repo on 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

Changes from the copies:

- **`closes.ts`:** the default address is 50066, and `Close` comes from
  `$lib/corr/types`.
- **`server.ts`, `dev.mjs`, `vite.config.ts`:** the ports are 50066 and
  5189.
- **`record.ts`:** the same as var-calculator's, with this project's
  ticker list.
- **`PlotlyChart.svelte`:** the y-axis refit on zoom and range buttons were
  removed, and a `height` prop was added.
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`:** unchanged apart from header comments.

## Data

The data was recorded on 7 Dec 2026, 20:04 UTC, through `scripts/record.ts`
over gRPC: ledger-service on 127.0.0.1:8082 and price-service on
127.0.0.1:8083, with no broker and no key. The window is fixed, from 1 Dec
2023 to 5 Dec 2026. This is the same design as `var-calculator/`, with
this project's own copy: the SPY, XLK, TQQQ and BTCUSD files are
byte-identical to var-calculator's.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | one `SecurityProto` per ticker, found by `EXCH_TICKER`: SPY, XLK, TQQQ (ETF, product type 23), BTCUSD (50), AAPL and NVDA (equity, 20) | 2.7 KB |
| `data/prices/SPY.jsonl`, `XLK.jsonl`, `TQQQ.jsonl` | 755 `PriceProto` daily closes each, 2023-12-01 → 2026-12-04, oldest first | 148 KB each |
| `data/prices/BTCUSD.jsonl` | 1,101 daily closes (weekends included), 2023-12-01 → 2026-12-05 | 218 KB |
| `data/prices/AAPL.jsonl`, `NVDA.jsonl` | 289 daily closes each, 2025-10-13 → 2026-12-04 (FinTekkers' single-stock history starts on 13 Oct 2025) | 57 KB each |
| `data/index.json` | when and where it was recorded, the window, and per ticker: uuid, row count, first and last close | 2.4 KB |

That is about 780 KB in total.

- **Which tickers.** FinTekkers has about three years of closes for SPY,
  XLK, TQQQ and BTCUSD. QQQ is not in FinTekkers. AAPL and NVDA are
  included to show how a shorter series shortens a listwise matrix. MSFT
  has the same 14 months and was left out to keep `data/` under 1 MB.
- **The closes are as FinTekkers stores them.** The recorder does not
  change them. They look dividend-adjusted (SPY's 1 Dec 2023 close is
  442.76).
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
for the fixed window. It saves the messages unchanged and stops on a
truncated or warned response.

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
  - `limit`: unset gives 1,000 rows with the default-limit warning;
    values above 10,000 are clamped silently;
  - `truncated` / `row_cap` are set when more rows matched;
  - an unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **39 tests pass**, with the guard loaded:
  - correlation 13, page-load 7;
  - services 14, offline guard 5.
- **`npm run test:offline`:** 39 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**, and both charts rendered;
  - the default view (all six series, 1Y) showed 252 returns from 4 Dec
    2025 to 4 Dec 2026, with XLK/TQQQ highest (0.97) and AAPL/NVDA lowest
    (0.10);
  - with the four 3-year series and All, it showed 754 returns, and the
    table matched the figures below;
  - SPY/BTCUSD rolling ended at 0.54, and AAPL/NVDA showed 229 windows
    from 8 Jan 2026.
- **Independent check:** `python3 scripts/check_figures.py data` is a
  plain-Python reimplementation. It reads the summary prices and uses
  `statistics.correlation`. It agrees with `page-load.test.ts` to 1e-10.
  Over the four 3-year series, all 754 returns (4 Dec 2023 → 4 Dec 2026):

  | | XLK | TQQQ | BTCUSD |
  | --- | --- | --- | --- |
  | SPY | 0.8942 | 0.9455 | 0.3898 |
  | XLK | | 0.9689 | 0.3544 |
  | TQQQ | | | 0.3817 |

  With all six series the matrix covers 288 returns from 14 Oct 2025, and
  AAPL/NVDA is 0.1024. SPY/BTCUSD rolling 60-day gives 695 windows, from
  0.0050 on 29 Feb 2024 to 0.5350 on 4 Dec 2026.
- **Small cases worked by hand** are in `correlation.test.ts`: r = ±1,
  0.5, and 11.5 / √(5 · 26.75); invariance to scale and shift; window
  slicing; listwise shortening; and rolling-window dating.
