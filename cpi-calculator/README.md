# cpi-calculator

A standalone, offline **starter project**: a CPI-U inflation calculator.
It answers four questions:

- What is $X in month A worth in month B dollars?
- What was cumulative inflation between those months?
- What was annualised inflation over the same span?
- What was the year-over-year change each month?

It is not a copy of a live fintekkers.org page. It is a starting point that
follows the same layout and rules as the other folders: recorded data, a
mock gRPC backend and a SvelteKit page, with no database and no network
access at run or test time.

The logic is plain functions in `web/src/lib/cpi/calc.ts`, marked
**"Extend here"**.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5187/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50064 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page has three parts:

- **The form:** an amount, plus an "in" month and a "worth in" month. It
  defaults to $100, Oct 2016 → Oct 2026. It shows the converted value,
  cumulative and annualised inflation, and both index levels. Results
  update as you type.
- **A chart** of the 12-month change, with 10Y, 30Y and All windows. The y
  axis refits to the window.
- **A year-over-year table** for the last 24 months or any year: the index,
  the 1-month change, the 12-month change, and the 12-month change rounded
  the way BLS prints it (one decimal).

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests for the calculator, the mock services (in-process), the server load over loopback gRPC, the BLS checks and the offline guard. |
| `npm run test:offline` | `npm test` inside a loopback-only network namespace. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services. |

## The starter logic (`web/src/lib/cpi/calc.ts`)

    value        = amount × CPI(B) / CPI(A)
    cumulative   = CPI(B) / CPI(A) − 1
    annualised   = (CPI(B) / CPI(A))^(12 / months) − 1     (none when A = B)
    12-month     = CPI(m) / CPI(m − 12) − 1
    1-month      = CPI(m) / CPI(m − 1) − 1

- **Inputs.** CPI-U is all items, US city average, not seasonally adjusted
  (1982–84 = 100). Changes are computed from the unrounded 3-decimal
  levels, as BLS does. `blsPct` rounds to one decimal, half away from zero.
- **The October 2025 gap.** BLS never published October 2025, because of
  the 2025 federal shutdown. Anything that needs that month is `n/a`:
  converting from or to Oct 2025, the 1-month change for Nov 2025, and the
  12-month change for Oct 2026. Nothing is interpolated.
  - Treasury's 325.604, which `tips/` uses for TIPS accrual, is a
    substitute for TIPS only, not a BLS index, so it is not used here.
- **Other functions:** `monthsFromCloses` (one level per month),
  `missingMonths`, `convert`, `change` and `yoyTable`. `view.ts` holds the
  labels and the chart spec.
- **Extend here:**
  - BLS annual averages;
  - seasonally adjusted changes (CUSR0000SA0 is on the same service);
  - core CPI (CUUR0000SA0L1E);
  - a different series picked by SERIES_ID in the server load.

## Offline: enforced, not just documented

The setup is the same as in `sigma-moves/`, `fx-forwards/` and
`tips-breakeven/`:

- **Guard.** `shared/offline-guard.mjs` is loaded by vitest, by both dev
  processes and by the mock server. `offline-guard.test.ts` checks it.
- **Namespace.** `npm run test:offline` runs the suite in a loopback-only
  network namespace (`unshare -rn`, or `sudo -n unshare -n` on the
  FinTekkers box).
- **Nothing phones home.** `.npmrc` turns off npm's notifier, funding and
  audit. The fonts come from `@fontsource/*` and Plotly from
  `plotly.js-dist` in `node_modules`. There are no CDNs, analytics or
  Google Fonts. The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/          ledger.ts, offline-guard.mjs (from fx-forwards, unchanged)
mock-services/   Security.Search + Price.Search over data/ (from fx-forwards, unchanged; port 50064)
  test/            data/ vs protos, RPC semantics, the guard
web/
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/cpi/     calc.ts (the starter logic), view.ts, types.ts
  src/lib/server/  closes.ts (from fx-forwards), cpi.ts (the server load)
  src/components/  PlotlyChart.svelte (from tips-breakeven / sigma-moves)
  src/tests/       calc, page-load (incl. BLS checks)
scripts/         dev.mjs, test-offline.sh, record.ts
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned (the same as the other projects) |
| `fx-forwards/`, `sigma-moves/`, `tips-breakeven/` (this repo) | layout, `shared/`, `mock-services/`, `closes.ts`, scripts, styling, chart component |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, recorded 7 Dec 2026 |

## Data

Recorded on 7 Dec 2026, 20:08 UTC, by `scripts/record.ts`. It sends the
page's own requests to ledger-service on 127.0.0.1:8082 and price-service
on 127.0.0.1:8083.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the CPI-U NSA series security (`CPI_SERIES`, `SERIES_ID` CUUR0000SA0) | 0.5 KB |
| `data/prices/CPI-U.jsonl` | 1,365 monthly levels, Jan 1913 (9.8) → Oct 2026 (337.511), every month except Oct 2025. They are stamped on the 1st of the month at 08:30 New York time (12:30 or 13:30 UTC) | 312 KB |
| `data/index.json` | when, where, row count, first and last | 0.6 KB |

- Each line is `{asOf, price, proto}`. `proto` is the bytes the live
  service returned, and a test checks the readable fields against it.
- The same series is in `tips/data/prices/` (same uuid, same 1,365 rows,
  recorded 3 Dec). It was recorded again here so the folder is
  self-contained.
- **No synthetic data.**

## Mocked RPCs

The mock code is copied from `fx-forwards/` unchanged; see that README for
the details. Every other RPC returns `UNIMPLEMENTED`.

- **`Security/Search`:**
  - `IDENTIFIER EQUALS` (here `SERIES_ID` "CUUR0000SA0"), plus
    SECURITY_ID, ASSET_CLASS and ISSUER_NAME;
  - an empty request is `INVALID_ARGUMENT`.
- **`Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - bounds: `as_of`, `date_range` and `horizon`, all inclusive;
  - results come newest first;
  - `limit`: unset gives 1,000 rows plus the warning (the full history is
    1,365 rows, so it truncates); values are clamped at 10,000;
  - `truncated` / `row_cap` are set when more rows matched.
  - The page asks for 10,000 through `closes.ts`'s `readAllPrices`.
- Errors end the stream with `call.emit("error", …)`.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **31 tests pass** with the guard loaded:
  - calc 10, page-load 7;
  - services 9, offline guard 5.
- **`npm run test:offline`:** 31 pass, through `sudo unshare -n`.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in the loopback-only namespace,** with headless Chromium:
  - curl to fintekkers.org failed, as expected;
  - **0 non-loopback requests, 0 failed requests, 0 console errors**;
  - the chart rendered and the table showed 24 rows;
  - the form showed "$100.00 in Oct 2016 = $139.62 in Oct 2026" (39.62%
    cumulative, 3.39% a year over 120 months).
- **Against BLS's published numbers.** BLS's own figures are not in the
  data. They are quoted from the BLS CPI news releases and checked in
  `page-load.test.ts`:
  - **June 2022:** index 296.311 and a 12-month change of 9.1%; the data
    gives 296.311 and 9.06% → 9.1%.
  - **December 2024:** index 315.605 and 2.9%; the data gives 315.605 and
    2.888% → 2.9%.
  - **January 2020:** 2.5%, matched.
  - **January 2025:** 3.0%, matched.
  - **The latest months were not checked against BLS:**
    - Sep 2026 computes to 3.738% → 3.7%;
    - Oct 2026 has no 12-month change, because Oct 2025 is missing.
- **Hand checks** are in `calc.test.ts`:
  - $100 in Jun 2021 is $109.06 in Jun 2022 (100 × 296.311 / 271.696);
  - Jun 2016 → Jun 2022 annualises to 3.5022% (checked in Python).
