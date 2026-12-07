# tips-breakeven

A standalone, offline **starter project** for TIPS breakeven inflation:

    breakeven = nominal Treasury yield − TIPS real yield, at the same maturity

It uses FedInvest end-of-day clean prices for every outstanding TIPS, note
and bond on **25 Nov 2026**, plus CPI-U for the index ratio. It is not a
copy of a live fintekkers.org page. It is a starting point that follows the
same layout and rules as the other folders: recorded data, a mock gRPC
backend and a SvelteKit page, with no database and no network access at run
or test time.

The logic is small: plain functions in `web/src/lib/breakeven/`, each with
an **"Extend here"** note saying what a real implementation would add.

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
| Web app (the page) | http://127.0.0.1:5186/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50063 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page shows:

- a headline for the ~10-year TIPS;
- the settlement date and reference CPI;
- a chart of breakeven (bp) by TIPS maturity;
- a chart of the interpolated nominal yield and the TIPS real yield;
- a table per TIPS: coupon, maturity, real clean price, index ratio,
  adjusted price, real yield, nominal yield and how it was found (exact,
  interpolated or extrapolated, with the CUSIPs on hover), and breakeven.

TIPS maturing within a year are greyed out and left off the charts by
default (a checkbox adds them). For these, a few months of carry and
seasonal CPI swamp the real yield.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (dates, yield, CPI, breakeven), the mock services (in-process), the page's server load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/breakeven/`)

| File | What it does |
| --- | --- |
| `dates.ts` | Day counts and month arithmetic. `couponPeriod(maturity, settle)` gives the previous and next coupon and the number of coupons left. Coupons step back from maturity in 6-month steps; a month-end maturity pays on month ends. |
| `yield.ts` | Street-convention (Treasury/SIFMA, Excel `YIELD` basis 1) accrued interest, price from yield, and yield from clean price (bisection). The last coupon period uses the simple-interest form. |
| `cpi.ts` | Reference CPI `CPI(M−3) + (d−1)/days(M) · (CPI(M−2) − CPI(M−3))` and index ratio `refCPI / base CPI`, both rounded to 5 decimals (31 CFR 356 App. B). `TREASURY_TIPS_INDEX` (Oct 2025 = 325.604, which BLS never published) is copied from `tips/web/src/lib/cpi.ts`. |
| `breakeven.ts` | `nominalCurve`: one yield per nominal maturity date (the mean when several securities share it). `readCurve`: exact, linear in days between neighbours, or flat beyond the ends. `buildBreakevens`: the page's rows, with skipped bonds and the reasons. |
| `view.ts` | Labels and the two Plotly specs. There are two charts rather than one with two axes: bp and %. |

**Simplifications** (each is an "Extend here"):

- **The breakeven is a plain yield difference.** There is no Fisher form
  `(1+n)/(1+r) − 1`, no deflation-floor value, no TIPS liquidity premium and
  no indexation-lag adjustment.
- **The nominal curve is linear between neighbouring maturities.** Old
  20/30-year bonds and notes that share a maturity are averaged. The curve
  is therefore a little jagged. For example, on 15 Feb 2036 the 4⅛% note
  yields 4.80% but the 4½% bond yields 4.60%. A fitted curve
  (Nelson–Siegel–Svensson) or on-the-run nominals only would smooth it.
- **Settlement = the price date (T+0).** This is what valuation-service
  does for FedInvest prices on the live `/free/tips` page: its reference
  CPI for 25 Nov 2026 is 336.548, i.e. day 25. Market settlement would be
  T+1. Here that would be Fri 27 Nov, because 26 Nov is Thanksgiving.
- **One price date.** The FedInvest end-of-day loader has a gap from
  27 Nov 2026, so 25 Nov 2026 is the last full day before it.
- **Other limits:** no ex-coupon handling, no odd first coupons, and all
  bonds are assumed semiannual.

## Offline: enforced, not just documented

The setup is the same as in `sigma-moves/` and `fx-forwards/`.

- **Guard.** `shared/offline-guard.mjs` (copied unchanged) throws on any
  non-loopback socket, DNS lookup or fetch. It is loaded by vitest
  (`setupFiles`), in both processes `npm run dev` starts, and by the mock
  server. `mock-services/test/offline-guard.test.ts` checks it.
- **Namespace.** `npm run test:offline` runs the suite in a loopback-only
  network namespace. It tries `unshare -rn` first, then falls back to
  `sudo -n unshare -n` on the FinTekkers box.
- **Nothing phones home.** `.npmrc` turns off npm's notifier, funding and
  audit. The IBM Plex fonts come from `@fontsource/*` and Plotly from
  `plotly.js-dist` in `node_modules`. There are no CDNs, analytics or
  Google Fonts. The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (fx-forwards' + LocalDateProto, ProductTypeProto)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts, src/services.ts, src/server.ts (from fx-forwards; port 50063)
  test/            data/ vs protos, RPC semantics (in-process), the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/breakeven/  the starter logic (pure functions, see above)
  src/lib/server/  closes.ts (gRPC reads, from fx-forwards), breakeven.ts (the server load)
  src/components/  PlotlyChart.svelte (from sigma-moves, range refit dropped)
  src/tests/       dates, yield, cpi, breakeven, page-load tests
scripts/
  dev.mjs, test-offline.sh   (from fx-forwards)
  record.ts        the recorder that wrote data/
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned in `package.json` (the same version as the other projects) |
| `fx-forwards/` / `sigma-moves/` (this repo) | layout, `shared/`, `mock-services/`, `closes.ts`, scripts, layout and styling, `PlotlyChart.svelte` |
| `tips/` (this repo) | `TREASURY_TIPS_INDEX` (cpi.ts), and the valuation-service reference figures for 91282CPU9 in `tips/data/load.json` used in the tests |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, recorded 7 Dec 2026 |

## Data

Recorded on 7 Dec 2026, 19:59 UTC, by `scripts/record.ts` over gRPC:
ledger-service on 127.0.0.1:8082 and price-service on 127.0.0.1:8083, with
no broker and no key. The recorder sends the page's own requests.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | 53 TIPS, 244 notes and 113 bonds maturing after 25 Nov 2026 (`PRODUCT_TYPE` + `MATURITY_DATE > 2026-11-25`), and the CPI-U NSA series (`SERIES_ID` CUUR0000SA0) | 259 KB |
| `data/prices/fedinvest-2026-11-25.jsonl` | 406 FedInvest clean prices stamped 25 Nov 2026 (00:00 UTC), one per priced security above; 4 new notes had no price that day | 100 KB |
| `data/prices/CPI-U.jsonl` | 45 CPI-U NSA monthly levels, Jan 2023 → Oct 2026 (337.511). Oct 2025 is missing: BLS never published it | 12.5 KB |
| `data/index.json` | when, where, counts | 0.8 KB |

That is 384 KB in total.

- **Lines.** Each line is `{readable fields…, "proto": "<base64>"}`.
  `proto` is the bytes the live service returned. A test checks the
  readable fields against it.
- **The day's price search, live vs mock.** The live day search returned
  991 prices, because it also includes bills, FRNs and so on. Only the 406
  for the recorded securities are kept. The page ignores the others anyway,
  since it matches prices to its securities by uuid.
- **No synthetic data.** Every number comes from FinTekkers.

## Mocked RPCs

Both RPCs are served on one port. Every other RPC returns `UNIMPLEMENTED`.
The semantics are copied from `fx-forwards/` and `sigma-moves/`, which
follow ledger-service and price-service-rust. There are two additions:

- **`Security/Search`.**
  - **`PRODUCT_TYPE EQUALS`** takes a string, the enum's name ("TIPS",
    "TREASURY_NOTE", "TREASURY_BOND"), as in ledger-service's
    `InMemorySecurityStore`. An unknown name matches nothing.
  - **`MATURITY_DATE`** takes a packed `LocalDateProto` with
    EQUALS/NOT_EQUALS/LESS_THAN(_OR_EQUALS)/MORE_THAN(_OR_EQUALS). A
    security with no maturity counts as the earliest date, like
    ledger-service's `NO_DATE`.
  - **Unchanged from fx-forwards:** IDENTIFIER, SECURITY_ID, ASSET_CLASS
    and ISSUER_NAME. Filters are ANDed, the latest version as of `as_of`
    is returned, and an empty request is `INVALID_ARGUMENT`.
- **`Price/Search`.**
  - Filters: `SECURITY_ID` and `AS_OF`, or none at all, which the page uses
    for "every price on this day".
  - Bounds: `as_of`, `date_range` and `horizon`, all inclusive.
  - Results come newest first.
  - `limit`: unset gives 1,000 rows plus the default-limit warning; a value
    is clamped at 10,000. `truncated` / `row_cap` are set when more rows
    matched.
  - Other filters are rejected.
- Errors end the stream with `call.emit("error", …)`.

## Verification (7 Dec 2026)

- **`npm test`:** 7 files, **49 tests pass** with the guard loaded:
  - dates 7, yield 7, cpi 6, breakeven 6, page-load 6;
  - services 12, offline guard 5.
- **`npm run test:offline`:** 49 pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` inside the loopback-only namespace,** with headless
  Chromium:
  - curl to fintekkers.org failed, as expected;
  - **0 non-loopback requests, 0 failed requests, 0 console errors**;
  - both charts rendered, with 53 table rows;
  - headline "91282CPU9 (15 Jan 2036): real 2.738%, nominal 4.730%,
    breakeven 199.2 bp".
- **Independent checks** (in the tests):
  - **valuation-service** (live `/free/tips`, same price 93.0625 on
    25 Nov 2026) for TII 1⅞ 01/15/36 gave reference CPI 336.54800, index
    ratio 1.03574, real yield 2.738% and accrued $7.02 per $1,000. This
    project gives the same four figures.
  - **A separate Python implementation** (datetime coupon schedule,
    Newton's method) gives:
    - real yield 2.738076%;
    - nominal yields 4.791486% (91282CPJ4), 4.797200% (91282CPZ8),
      4.599854% (912810FT0) and 4.982316% (912810QE1);
    - an interpolated 4.729850% at 15 Jan 2036, so breakeven 1.991774%;
    - 4.153653% for the last-period 912810PS1, also checked by hand.
- **Plausibility.** All 48 TIPS beyond one year show breakevens between
  ~145 and ~216 bp.
