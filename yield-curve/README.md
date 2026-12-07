# yield-curve

A standalone, offline **starter project** for the US Treasury curve. It
takes recorded FedInvest end-of-day prices for every bill, note and bond on
one date and works out a yield for each one. It then bootstraps a zero
curve from 13 "on-the-run-ish" benchmarks and reads par yields and 1-year
forward rates off that curve. A small page shows the curve and how it moved
over a week, in basis points.

This is not a copy of a live fintekkers.org page. It is a starting point
that follows the same layout and rules as the other folders: recorded data,
a mock gRPC backend and a SvelteKit page, with no database and no network
access at run or test time. The logic is a set of plain functions in
`web/src/lib/curve/`. Each file has an **"Extend here"** note saying what a
real implementation would add.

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
| Web app (the page) | http://127.0.0.1:5184/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50061 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page has these controls:

- the curve date: **25 Nov 2026** (the default) or **18 Nov 2026**;
- the curve: **Zero**, **Par** or **1y forward**;
- whether to overlay the other date as a dashed line.

It shows:

- a chart of the chosen curve, with the benchmark yields as dots and a
  hover tooltip that gives both dates and the change;
- a tenor table (3M to 30Y) with the zero, par and 1y forward rates, the
  interpolated benchmark yield, and the change in bp of the chosen curve
  against the other date;
- a security table, showing either the 13 benchmarks or all ~400 priced
  securities. Columns: CUSIP, type, coupon, maturity, clean price,
  accrued, dirty price, yield, the bills' discount rate, and the yield
  change in bp for securities priced on both dates.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (dates, price→yield, curve maths, benchmark selection, formatting), the mock services in-process, the page's reads and server load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/curve/`)

| File | What it does |
| --- | --- |
| `bond.ts` | Price → yield. Builds the semiannual coupon schedule back from maturity, applying the month-end rule (31 Oct → 30 Apr). Accrued interest is ACT/ACT. Notes and bonds get a street-convention yield to maturity, solved by bisection. Bills get Treasury's bond-equivalent yield (simple interest up to 182 days, the quadratic formula beyond) and the bank discount rate. |
| `curve.ts` | Linear interpolation on zero rate (flat beyond the end nodes), discount factors, the bootstrap, par yields and 1-year forwards. |
| `select.ts` | Picks the benchmarks and drops prices it can't use (see below). |
| `build.ts` | `buildCurve` (the view model for one date) and `compareCurves` (the change in bp per tenor and per security). |
| `dates.ts`, `format.ts`, `types.ts` | Calendar helpers, display helpers and shared types. |

**Conventions.**

- Rates are semiannually compounded. Time is actual days / 365 from the
  price date, so DF(t) = (1 + z/2)^(−2t).
- **Settlement is the price date itself**, not T+1. This is a simplification.

**Benchmarks ("on-the-run-ish").**

- **Notes and bonds.** For each tenor (2, 3, 5, 7, 10, 20 and 30 years), the
  benchmark is the most recently issued security whose original term
  (maturity − issue date) is within 9 months of that tenor.
- **Bills.** For each target (1, 2, 3, 4 and 6 months, and 1 year), the
  benchmark is the bill whose maturity is closest to the target.
  FinTekkers' FedInvest feed lists 17-, 26- and 52-week bills but no 4-, 8-
  or 13-week bills, so older bills fill the short end.
- **Skipped prices.** The selection skips securities that have matured. It
  also skips **FedInvest's placeholder** for a new listing: a price of
  exactly 100 within 14 days of issue. On 18 Nov 2026 the new 3Y, 10Y and
  30Y show it, so the previous issues stand in for them that day. On 25 Nov
  2026 the new 17- and 26-week bills show it. A security listed twice on
  one day (11 are, with identical prices) is counted once.

**Bootstrap.**

- Benchmarks are taken in maturity order. For each one, the zero rate at
  its maturity is found by bisection. It is the rate that, together with
  the earlier nodes and linear interpolation between them, discounts the
  benchmark's cash flows to its dirty price.
- Coupons that fall in a gap between nodes (for example 10y to 20y) move
  with the new node.
- Every benchmark reprices exactly.

**Par and forward rates.**

- **Par yield at T.** The coupon c that prices a bond paying at T, T − ½, …
  to a clean price of 100, allowing for accrued interest in a short first
  period: c/2 · (Σ DF(tᵢ) − accrued fraction) + DF(T) = 1. Up to 6 months,
  the par yield equals the zero rate.
- **1y forward from t.** 2·((DF(t)/DF(t+1))^½ − 1).

**Simplifications to know about:**

- The curve is an exact fit to 13 securities with linear zero rates. The
  forward curve therefore has kinks at the nodes and a sawtooth where the
  20Y benchmark sits above the 30Y (20 years is the cheap point of the
  Treasury curve). A smooth fitted curve (Nelson-Siegel-Svensson, splines)
  is the natural next step.
- There is no T+1 settlement, no holiday calendar and no odd first coupon,
  and bills use 365-day years.
- FedInvest prices are single end-of-day prices, with no bid/ask.

## Offline: enforced, not just documented

This is the same setup as `sigma-moves/` and `fx-forwards/`.

- **Guard.** `shared/offline-guard.mjs` is copied unchanged. It is loaded by
  vitest (`setupFiles`), by both processes `npm run dev` starts
  (`NODE_OPTIONS=--import`) and by the mock server. Anything other than
  loopback throws `OfflineViolation`. `mock-services/test/offline-guard.test.ts`
  checks that the guard works.
- **Namespace.** `npm run test:offline` runs the suite in a loopback-only
  namespace. It uses `unshare -rn` where that works; on the FinTekkers box
  it falls back to `sudo -n unshare -n` and then drops back to the calling
  user.
- **Nothing phones home.**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The fonts come from `@fontsource/*` in `node_modules`.
  - The chart is plain SVG (`web/src/components/CurveChart.svelte`), so
    there is no chart library or CDN.
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/          ledger.ts (adds ProductTypeProto), offline-guard.mjs
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/           store.ts, services.ts (adds PRODUCT_TYPE), server.ts (port 50061)
  test/          semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/components/  CurveChart.svelte (SVG line chart with a crosshair tooltip)
  src/lib/curve/   the starter logic (pure functions, see above)
  src/lib/server/  grpc.ts (clients + request builders), treasuries.ts (the server load)
  src/tests/       dates, bond, curve, select, format, page-load tests
scripts/         dev.mjs, test-offline.sh, record.ts
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned in `package.json` (the same version as the other projects); loaded only through `shared/ledger.ts` |
| `fx-forwards/` (this repo, itself from `sigma-moves/`) | the layout, `shared/`, `mock-services/`, scripts and styling; `grpc.ts` is trimmed from its `closes.ts` |
| FinTekkers ledger-service (Security.Search), price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

## Data

The data was recorded on 7 Dec 2026 at 19:59 UTC by `scripts/record.ts`.
It used the page's own request builders over gRPC: ledger-service on
127.0.0.1:8082 and price-service on 127.0.0.1:8083, with no broker and no
key.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | 405 `SecurityProto`s: the nominal Treasuries (TBILL 1, TREASURY_NOTE 2, TREASURY_BOND 3) priced on at least one curve date | 261 KB |
| `data/prices/2026-11-25.jsonl` | 414 `PriceProto`s, FedInvest closes stamped 25 Nov 2026 00:00 UTC (403 securities; 11 listed twice) | 99 KB |
| `data/prices/2026-11-18.jsonl` | 407 `PriceProto`s for 18 Nov 2026 (402 securities) | 97 KB |
| `data/index.json` | when and where the data was recorded, with live and kept counts | 0.6 KB |

That is about 460 KB in total. Each line is
`{readable summary…, "proto": "<base64 of the message as the service returned it>"}`,
and a test checks that the summary agrees with `proto`.

- **Trimmed to what the curve uses.** The live security searches return
  1,719 bills, 1,135 notes and 158 bonds, most of them matured. The live
  price searches return 991 and 984 prices, which include TIPS, FRNs,
  equities, FX and rate series. The recorder keeps only the nominal
  Treasuries priced on a curve date, and their prices. The mock therefore
  answers the page's requests with the rows the page would keep, not with
  every row the live service would send.
- **Dates.** FedInvest end-of-day prices in FinTekkers stop after 25 Nov
  2026, so that is the latest curve date. 18 Nov is the week before.

## Mocked RPCs

Both RPCs are served on one port. Every other RPC returns `UNIMPLEMENTED`.

- **`Security/Search`.** The page sends `PRODUCT_TYPE EQUALS` "TBILL",
  "TREASURY_NOTE" and "TREASURY_BOND", one call each. The mock matches the
  `ProductTypeProto` name, as ledger-service's `PRODUCT_TYPE_ATTR` does.
  Filters are ANDed. An empty request gets `INVALID_ARGUMENT`. A filter the
  mock doesn't implement gets `UNIMPLEMENTED`.
- **`Price/Search`.** The page sends one call per curve date: a
  `date_range` covering [D 00:00:00Z, D 23:59:59Z], `as_of` at the end of
  that day, `limit` 10,000 and no security filter. The rest is copied from
  sigma-moves, which follows price-service-rust:
  - bounds are inclusive and results come newest first;
  - an unset `limit` gives 1,000 rows plus the warning, and a limit above
    10,000 is clamped;
  - `truncated` and `row_cap` are set when rows are cut;
  - the `SECURITY_ID` and `AS_OF` filters are supported, and any other
    filter gets `INVALID_ARGUMENT`.

  The page refuses a truncated or warned response.
- Errors end the stream with `call.emit("error", …)`.

## Verification (7 Dec 2026)

- **`npm test`:** 8 files, **68 tests pass**, with the guard loaded:
  - dates 6, bond 11, curve 10, select 6, format 4, page-load 10;
  - services 16, offline guard 5.
- **`npm run test:offline`:** 68 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**;
  - the summary read "25 Nov 2026: 2Y 4.598% · 10Y 4.815% · 30Y 5.215%
    par · 10Y −26.3 bp since 18 Nov 2026";
  - the Zero, Par, 1y forward and 18 Nov views all rendered.
- **Independent checks.** A separate Python script used `decimal`, a
  hand-written schedule and a secant solver. Its figures are pinned in the
  tests:
  - 10Y 91282CRX1 at 101.4375: accrued 0.138122, yield 4.816578 %;
  - 20Y 912810UX4 at 98.25: accrued 1.420516, yield 5.268057 %;
  - 2Y 91282CRU7: 4.606190 % on 25 Nov and 4.793423 % on 18 Nov,
    a change of −18.723 bp;
  - bills: the 29-day bill has a BEY of 4.129902 % and a discount rate of
    4.060006 %; the 337-day bill has a quadratic BEY of 4.507018 %;
  - the bootstrapped bill and 2Y zero nodes (4.165935 % … 4.601466 %) match
    a separate Python bootstrap to 6 decimals.
- **Internal identities.**
  - On a flat 5 % curve, the bootstrap recovers 5 % and par = forward = 5 %.
  - Every benchmark reprices to its dirty price.
  - The near-par 2Y and 10Y have par yields within 1.5 bp of their own
    yields.
  - Every tenor's par yield is within 3 bp of the interpolated benchmark
    yield.
