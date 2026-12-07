# credit-spread

A standalone, offline **starter project** for corporate credit spreads. It
takes the **CoreWeave 9.25% Senior Notes due 1 Jun 2030** (ISIN
USU2069EAA83) and their recorded iFAST closes, and puts each close against
the US Treasury curve built from FedInvest closes on the same day. For each
day it works out:

- the bond's yield;
- the **G-spread** (the bond's yield minus the Treasury yield at its
  maturity);
- the **Z-spread** (the constant spread over the bootstrapped Treasury zero
  curve that reprices the bond).

A small page shows the spread history as a chart and a table of yield,
G-spread and Z-spread for each date.

This is not a copy of a live fintekkers.org page. It is a starting point
that follows the same layout and rules as the other folders: recorded data,
a mock gRPC backend and a SvelteKit page, with no database and no network
access at run or test time. The logic is a set of plain functions in
`web/src/lib/spread/`. Each file has an **"Extend here"** note.

## Run it

You need Node 20 or later (tested on 22.23). **`npm install` is the only
step that uses the network**, to fetch packages from the public npm
registry. Every command after that runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5210/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50087 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page has three parts:

- a summary for the latest date: yield, G-spread, Z-spread, and how far the
  Z-spread has moved since the first date;
- a chart of the Z-spread and G-spread in bp, 27 Aug to 25 Nov 2026, with a
  hover tooltip;
- a table, newest first. Columns: date, clean, dirty, yield, the Treasury
  yield at the bond's maturity, the zero rate at maturity, G-spread and
  Z-spread. Under it, the largest repricing error and the dates that were
  skipped.

| Script | What it does |
| --- | --- |
| `npm test` | Runs the unit tests (bond maths against valuation-service, spread identities), the mock services in-process, the page's reads and server load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | Runs `npm test` inside a network namespace with only loopback up. |
| `npm run check` | Runs svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/`. It needs the live services and is the only command allowed to leave loopback. |
| `python3 scripts/verify.py` | Runs the independent check of the 25 Nov row (see Verification). |

## The starter logic

| File | What it does |
| --- | --- |
| `lib/spread/corporate.ts` | Price → yield for the bond. The coupon schedule is semiannual, generated back from maturity (1 Jun / 1 Dec). Accrued interest uses **30/360 US**. The yield is street convention, with the fractional first period also in 30/360 days / 180. |
| `lib/spread/spread.ts` | Builds the Treasury curve for each date, then the G-spread, Z-spread, repricing check and history (`spreadHistory`). |
| `lib/curve/*` | Copied from `yield-curve/` unchanged. It covers Treasury price → yield (ACT/ACT, bills' bond-equivalent yield), choosing the 13 benchmarks (bills at 1, 2, 3, 4 and 6 months and 1 year; the newest 2- to 30-year issues), and the bootstrap with linear zero rates. |

**Definitions.**

- **G-spread** is the bond's yield minus the Treasury benchmark yields,
  interpolated linearly at the bond's maturity. Time is actual days / 365.
  The bond's maturity always falls between the 3Y and 5Y benchmarks here.
- **Z-spread** is the s that solves
  dirty = Σ CFᵢ · (1 + (z(tᵢ) + s)/2)^(−2tᵢ).
  z is the bootstrapped semiannual zero curve, and tᵢ is actual days / 365
  from the price date. The solver is bisection.
- **Repricing.** Each row carries `repriced`, the bond's PV at its own
  Z-spread. The page and the tests check that it equals the dirty price.
- **I-spread is out of scope.** It needs a swap curve (SOFR swaps), and
  FinTekkers records no swap rates. The page says so.

**Dates.** A bond close counts only if FedInvest priced all 13 benchmarks
on the same day. Three of the 65 closes are skipped:

- 7 Sep and 12 Oct 2026: no Treasury prices (Labor Day and Columbus Day);
- 11 Nov 2026 (Veterans Day): 2 Treasury prices, none of them benchmarks.

That leaves **62 dates**, from 27 Aug to 25 Nov 2026.

**Simplifications to know about:**

- Settlement is the price date for both the bond and the Treasuries. There
  is no T+1 and no holiday calendar.
- The bond yield is 30/360, but the Treasury yields are actual/actual, so
  the G-spread mixes day counts.
- The real notes are callable at 104.625 from 1 Jun 2027 (see
  `corporate-bond/`'s call schedule). The ledger record says
  `callable = false`. Every spread here is to maturity. An option-adjusted
  spread is the natural next step.
- 30/360 has no February end-of-month rule, and the long first coupon
  (dated 27 May 2025, first paid 1 Dec 2025) is not modelled. Neither
  affects these dates.
- iFAST and FedInvest give single end-of-day prices, with no bid/ask.

## Offline: enforced, not just documented

This is the same setup as `yield-curve/` and `sigma-moves/`.

- **Guard.** `shared/offline-guard.mjs` is copied unchanged. It is loaded
  by vitest (`setupFiles`), by both processes `npm run dev` starts
  (`NODE_OPTIONS=--import`) and by the mock server.
- **Namespace.** `npm run test:offline` uses `unshare -rn`, or on the
  FinTekkers box `sudo -n unshare -n`, dropping back to the calling user.
- **Nothing phones home.** `.npmrc` turns off npm's notifier, funding and
  audit. The fonts come from `@fontsource/*`. The chart is plain SVG
  (`web/src/components/SpreadChart.svelte`). The servers bind to 127.0.0.1
  only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/          ledger.ts, offline-guard.mjs (from yield-curve)
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory (from yield-curve)
web/
  src/routes/      +page.svelte, +page.server.ts, reduced +layout.svelte
  src/components/  SpreadChart.svelte (SVG time series with a crosshair tooltip)
  src/lib/spread/  corporate.ts, spread.ts: the starter logic
  src/lib/curve/   Treasury maths from yield-curve, plus the shared types
  src/lib/server/  grpc.ts (clients + request builders), spreads.ts (the server load)
  src/tests/       corporate, spread, page-load tests
scripts/         dev.mjs, test-offline.sh, record.ts, verify.py
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned in `package.json` (the same version as the other projects); loaded only through `shared/ledger.ts` |
| `yield-curve/` (this repo) | the layout, `shared/`, `mock-services/`, scripts, styling, and `lib/curve/` (Treasury yields, benchmarks, bootstrap) |
| `corporate-bond/` (this repo) | the bond's ISIN and terms, plus valuation-service's recorded yields (`data/load.json`), used as test references |
| FinTekkers ledger-service (Security.Search), price-service (Price.Search) | live on the FinTekkers box, recorded 7 Dec 2026 |

## Data

The data was recorded on 7 Dec 2026 at 22:30 UTC by `scripts/record.ts`.
It used the page's own request builders over gRPC, against ledger-service
on 127.0.0.1:8082 and price-service on 127.0.0.1:8083, with no broker and
no key.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | The bond's `SecurityProto`, then 77 Treasury `SecurityProto`s: every security that was a benchmark on at least one date | 50 KB |
| `data/prices/bond.jsonl` | 65 `PriceProto`s: the bond's iFAST closes from 27 Aug to 25 Nov 2026, stamped 00:00 UTC | 17 KB |
| `data/prices/treasuries.jsonl` | 829 `PriceProto`s: FedInvest closes of each date's 13 benchmarks (some days list a security twice), plus the 2 non-benchmark prices on 11 Nov | 199 KB |
| `data/index.json` | When and where the data was recorded, with live and kept counts for each date | 7 KB |

That is about 275 KB in total. Each line is
`{readable summary…, "proto": "<base64 of the message as the service returned it>"}`,
and a test checks that the summaries agree with `proto`.

- **Trimmed to what the page uses.** On each date the live Price.Search
  returns about 960–990 prices: about 390–410 Treasuries, plus TIPS, FRNs,
  equities, FX and rate series. Security.Search returns 3,012 Treasuries.
  The recorder runs `yield-curve`'s benchmark selection on the full live
  set and keeps only the 13 benchmarks. Run on the kept rows, the same
  selection picks the same securities (a test checks that every date
  except the three holidays still builds a full 13-benchmark curve).
  The mock therefore answers the page's requests with the rows the page
  uses, not with every row the live service would send.
- **Dates.** The bond's iFAST closes start on 27 Aug 2026. FedInvest
  end-of-day prices in FinTekkers are complete only up to 25 Nov 2026, so
  the window ends on that day. The bond's 26 and 27 Nov closes are not
  recorded.

## Mocked RPCs

Both RPCs are served on one port, and every other RPC returns
`UNIMPLEMENTED`. The services are `yield-curve/`'s, unchanged.

- **`Security/Search`.**
  - The page sends `IDENTIFIER EQUALS` the ISIN (the bond), then
    `PRODUCT_TYPE EQUALS` "TBILL", "TREASURY_NOTE" and "TREASURY_BOND".
  - It also supports `SECURITY_ID`, `ASSET_CLASS`, `SECURITY_ISSUER_NAME`
    and `uuIds`.
  - It returns the latest version of each security as of `as_of`.
  - An empty request gets `INVALID_ARGUMENT`, and so does a timestamp
    without a zone. Other filters get `UNIMPLEMENTED`.
- **`Price/Search`.**
  - The page sends `SECURITY_ID EQUALS` the bond with a `date_range`
    (27 Aug–25 Nov window), then one `date_range` call per close date
    (that UTC day) with no security filter.
  - It follows price-service-rust's rules: `limit` (default 1,000 with a
    warning, 10,000 at most), `truncated` / `row_cap`, newest first.
  - It rejects unsupported filters.

## Verification (7 Dec 2026)

- **`npm test`:** 5 files, **45 tests pass**, with the guard loaded:
  - corporate 9, spread 7, page-load 7;
  - services 17, offline guard 5.
- **`npm run test:offline`:** the same 45 tests pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page (99 requests) with **0 non-loopback
    requests, 0 failed requests and 0 console errors**, and the IBM Plex
    fonts loaded;
  - the summary read "25 Nov 2026: yield 16.268% · G 1167 bp · Z 1167 bp ·
    Z +498.4 bp since 27 Aug 2026", with the chart drawn and 62 table rows.
- **Against valuation-service.** `corporate-bond/data/load.json` holds the
  live YIELD_TO_MATURITY for this bond: settlement 4 Dec 2026, accrued
  0.0770833. `bondYield` matches it to 1e-12 at 81.375 (16.474602 %) and to
  1e-11 at 60 (27.902563 %).
- **Independent check, `scripts/verify.py`.** This is separate Python with
  its own dates, 30/360 and ACT/ACT schedules, and a secant solver. For
  25 Nov at 81.744 it gives:
  - accrued 4.470833 and yield 16.267744 %;
  - 3Y 4.590402 % and 5Y 4.620392 %, so the Treasury yield at maturity is
    4.598707 %;
  - **G 1166.9036 bp, Z 1166.9291 bp**.

  These figures are pinned in `page-load.test.ts`. The 25 Nov 2Y yield
  (4.606190 %) matches yield-curve's own check.
- **Repricing.** On all 62 dates, the bond priced at its Z-spread equals its
  dirty price to within 1e-9 per 100 (in practice about 1e-12). On
  synthetic curves (flat and sloped), a price built at a known spread
  returns that spread to 1e-12.
- **The shape.** G and Z agree within 10 bp on every date: the curve is
  nearly flat around 3–4 years. The Z-spread went from 668.5 bp on 27 Aug
  to 1166.9 bp on 25 Nov, a widening of about 498 bp.
