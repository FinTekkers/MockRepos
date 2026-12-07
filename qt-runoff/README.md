# qt-runoff

A **starter project**: Treasury runoff from the Federal Reserve's SOMA
portfolio under a monthly redemption cap.

For each of the next 24 months it takes the face of the SOMA Treasuries
maturing that month and lets runoff = min(maturing, cap). The rest is
reinvested at auction, split between bills and coupon securities by an
assumed share. The result is the projected holdings path.

The page shows:

- the holdings path as a chart;
- a monthly table, where you can edit every month's cap;
- preset caps and the bills share, which also rerun the projection in the
  browser.

This folder is not a copy of a live page. It is a starting point built on
the same pattern as the other folders: recorded data, a mock gRPC backend
and a small SvelteKit page. Nothing needs a database or the network at run
or test time. The logic is deliberately small, and the places to build on
are marked **"Extend here"** in the code. The layout is copied from
`cash-ladder/`, which was itself adapted from `risk-limits/`. It uses the
same SOMA week, in its own copy of the data.

## Run it

You need Node 20 or later (tested on 22.23). **`npm install` is the only
step that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app | http://127.0.0.1:5197/ (`WEB_PORT` to change) |
| Mock gRPC server (Position, Security) | 127.0.0.1:50074 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests, with the offline guard loaded. Covers the runoff functions, the assumptions file, the mock services (in-process and over loopback), the page's load over a loopback mock (checked against an independent Python rebuild), the page in jsdom (editing caps), and the guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/` from the live ledger-service. It is the only command allowed to leave loopback. |
| `python3 scripts/verify.py` | The independent check (see Verification). |

## The assumptions: `data/assumptions.json`

**This file holds assumptions, not recorded data.** Edit it freely. The
server reads it on every load.

| Field | Default | What it is |
| --- | --- | --- |
| `treasuryCap.perMonth` | **0** | The Fed's Treasury redemption cap, in dollars a month. See below. |
| `treasuryCap.overrides` | `{}` | Caps for single months, e.g. `{ "2027-06": 25000000000 }`. |
| `treasuryCap.presets` | $0, $5B, $25B, $30B, $60B | The page's preset buttons, each labelled with the period the Fed used it. |
| `reinvestment.billsShare` | **0.25** | The share of rolled-over principal assumed to go into bills. The rest goes into coupons. **Illustrative, not a Fed figure.** |

**Why the default cap is $0.** The brief asked for the Fed's current
Treasury cap, with nothing looked up online. So the value comes from the
model's own knowledge, which runs to mid-2026, and it is labelled that way
in the file and on the page:

- In October 2025 the FOMC decided to conclude the reduction of its
  securities holdings on 1 December 2025.
- Since then, all maturing Treasury principal has been rolled over at
  auction. So the effective cap on Treasury runoff is $0 a month, and with
  the default the total holdings path is flat.
- The earlier caps are presets, each with the period it was in force from
  memory: $30B (Jun–Aug 2022), $60B (Sep 2022–May 2024), $25B (Jun 2024–
  Mar 2025) and $5B (Apr–Nov 2025).
- **Check the latest FOMC implementation note before relying on any of
  these.**

`RUNOFF_ASSUMPTIONS=<file>` points the server at another file. A bad value
(a negative cap, a month that is not YYYY-MM, a bills share outside 0–1)
shows as an error on the page that names the field.

## What the page shows

- **Header:** holdings now and in 24 months, plus the totals maturing, run
  off and reinvested, and how many months the cap was reached.
- **Assumptions:** the cap's label and basis, and preset buttons that set
  every month. There is an "other ($B)" field, the bills share (%) and a
  reset back to the file's values. Every control reruns the projection in
  the browser.
- **Projected Treasury holdings:** a stacked area chart with coupons at the
  bottom and bills on top. A line marks the total. It starts at the as-of
  date and has one point for each month end, and hovering shows the
  figures.
- **Month by month:**
  - columns for maturing bills, maturing coupons, the cap (an editable
    input in $B), runoff, reinvested and holdings;
  - a bold runoff marks a month where the cap was reached;
  - "Show N" lists the securities maturing that month, with their coupon
    rates.

With the recorded data (as of 2 Dec 2026, Dec 2026 to Nov 2028):

| | $0 (default) | $5B | $25B | $60B |
| --- | --- | --- | --- | --- |
| Holdings now | $4.488T | same | same | same |
| Maturing in 24 months | $1.521T | same | same | same |
| Runoff | $0 | $120.0B | $583.6B | $1,051.5B |
| Holdings in 24 months | $4.488T | $4.368T | $3.904T | $3.436T |
| of which bills (25% share) | $380.4B | $350.4B | $234.5B | $117.5B |
| Months the cap is reached | 24 | 24 | 19 | 10 |

Holdings now are $589.4B of bills and $3.898T of coupons. The coupons
include $279.6B of TIPS at par and $22.9B of FRNs. Maturities are heaviest
in the first three months ($227.9B, $167.4B and $160.5B), and the lightest
month has $19.0B.

## The starter logic

`web/src/lib/runoff/runoff.ts` holds plain functions, with no gRPC and no
SvelteKit. The page imports the same module in the browser.

- **Buckets** (`bucketOf`): bills are TBILL. Coupons are notes, bonds,
  TIPS and FRNs. The cash row is not a Treasury.
- **Holdings** (`startingHoldings`): the face of the Treasuries maturing
  after the as-of date, by bucket.
- **Maturities** (`monthlyMaturities`): the face maturing in each of the 24
  calendar months from the as-of month (after the as-of date), by bucket,
  with the securities.
- **Caps** (`capsFor`): the monthly cap, with per-month overrides.
- **Runoff** (`projectRunoff`), each month:
  - Runoff = min(maturing, cap). As in the Fed's 2022 plan, coupon
    securities count against the cap first, and bills make up any
    remainder. This affects only how the runoff splits between bills and
    coupons, not its total.
  - Reinvested = maturing − runoff. `billsShare` of it goes into bills and
    the rest into coupons.
  - Holdings at the end of the month: each bucket loses what matured in it
    and gains what was reinvested into it. So the total falls by exactly
    the runoff.
- **Summary** (`summary`): start, end, the sums, and the months where the
  cap was reached.

Server side, in `web/src/lib/server/`:

- **`holdings.ts`** loads the holdings: Position.Search, then one
  Security.Search for each Treasury maturing within the horizon. The
  coupon rate comes from Security.Search and shows in the drill-down.
- **`runoff-page.ts`** is the load. It loads the holdings once per as-of
  date and caches them, reads the assumptions on every load, and sends the
  maturities, the assumptions and the projection at the file's caps.
- **`data.ts`** reads the as-of date (`RUNOFF_AS_OF` overrides it) and the
  assumptions, and validates them.

### Simplifications

- **Securities bought at auction do not mature again within the 24
  months.** In reality, reinvested bills would mature, count against the
  cap and roll again. Here they stay as bills. This changes the mix
  between bills and coupons, and it can understate runoff in months where
  the cap does not bind.
- **Only the Treasury portfolio is modelled.** There is no MBS paydown
  (reinvested into bills since Dec 2025), no reserve-management bill
  purchases, and no other balance-sheet items.
- **Amounts are face (par).** TIPS are at par, without inflation
  compensation. FRNs are at face.
- **Maturities are bucketed by their scheduled date**, not rolled for
  weekends.
- **The horizon is fixed at 24 months** (`HORIZON_MONTHS`). The recording
  holds the terms of the 161 securities maturing in it, so a longer
  horizon needs a new `npm run record`.

### Extend here

- Roll reinvested bills at their own maturities (e.g. a 4-, 13- or 26-week
  mix), so they count against later caps.
- Split coupon reinvestment by tenor, in proportion to the auction sizes.
- Add MBS principal and reserve-management purchases.
- Step the cap down on a date (`treasuryCap.overrides` already allows
  per-month caps).

## Offline: enforced, not just documented

This uses the same three checks as the other folders:

- `shared/offline-guard.mjs` is loaded by vitest, by both processes that
  `npm run dev` starts, and by the mock server. It is tested in
  `mock-services/test/offline-guard.test.ts`.
- `npm run test:offline` runs the tests in a loopback-only network
  namespace, through `unshare -rn` or `sudo -n unshare -n`.
- Nothing phones home: `.npmrc` turns off npm's update notifier, funding
  and audit calls, the fonts come from `@fontsource`, there are no CDNs,
  and everything binds to 127.0.0.1.

## Layout

```
data/            recorded ledger-models messages, and assumptions.json (editable)
shared/          ledger.ts (the one loader for @fintekkers/ledger-models), offline-guard.mjs
mock-services/   gRPC server: Position.Search and Security.Search as replays over data/
  src/             keys.ts, store.ts, services.ts, server.ts
  test/            services in-process and over loopback, data/ vs protos, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (controls; reruns the projection), +page.server.ts, +layout.svelte
  src/lib/runoff/  runoff.ts (the starter logic), format.ts
  src/lib/server/  holdings.ts (the load), runoff-page.ts, data.ts (assumptions), grpc.ts
  src/components/  HoldingsChart (SVG stacked area), RunoffTable (editable caps, drill-down)
  src/tests/       runoff functions, assumptions, load over loopback, page (jsdom)
scripts/
  dev.mjs, test-offline.sh, record.ts
  verify.py        the independent Python rebuild of the path
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned in `package.json`, the same version as the other folders |

There are no `.proto` files and no ui-service code. The styling follows
`soma/`, `risk-limits/` and `cash-ladder/`.

## Data

Recorded on 7 Dec 2026 at 20:30 UTC from the live ledger-service on the
FinTekkers box (127.0.0.1:8082). The data is **as of 2 Dec 2026**, the
latest weekly H.4.1 date, for the portfolio "Federal Reserve SOMA
Holdings".

| File | Contents | Size |
| --- | --- | --- |
| `data/positions.jsonl` | 436 `PositionProto`s from the one Position.Search: SECURITY_ID × IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE, with DIRECTED_QUANTITY. No warnings. | 285 KB |
| `data/securities.jsonl` | 161 Security.Search calls (SECURITY_ID EQUALS), one for each Treasury maturing Dec 2026–Nov 2028: 90 notes, 50 bills, 8 TIPS, 8 FRNs and 5 bonds. Each line holds the request, its key, the responses and a readable summary. | 158 KB |
| `data/index.json` | When and where it was recorded, the as-of date, the horizon, and the Position.Search request, its response stamp and chunk sizes. | 2 KB |
| `data/assumptions.json` | The cap and the bills share (**assumptions**, not recorded) | 1 KB |

That is 0.45 MB in total.

**A note on `soma/`.** `soma/` recorded the same week on 3 Dec and has 429
positions, with $539.9B of bills. The ledger has since loaded 7 more
positions for that week and changed 6, mostly bills. So this project's
$589.4B of bills, and its totals, differ from `soma/`'s page.
`risk-limits/` and `cash-ladder/`, recorded on 7 Dec, have the same 436
positions.

`npm run record` (`AS_OF`, `LEDGER_ADDR` to override) runs the page's own
`loadHoldings` through a recording proxy. It is read only, and it stops
before writing anything if it sees any error, any warning, or a security
with no terms.

## Mocked RPCs

Both are **replays**, matched on the request's exact bytes. Every other RPC
returns `UNIMPLEMENTED`, and a failed stream ends with
`call.emit("error", …)`.

- **`Position/Search`** (ledger-service) returns the one recorded search,
  echoing the request. Any other search is `INVALID_ARGUMENT`.
- **`Security/Search`** (ledger-service) returns the recorded responses for
  the 161 securities. Any other request is `INVALID_ARGUMENT`, naming the
  security.

## Verification (7 Dec 2026)

- **`npm test`:** 45 tests in 6 files pass, with the guard loaded:
  - runoff functions: 14;
  - assumptions: 3;
  - mock services: 10;
  - load over loopback: 7;
  - page in jsdom: 6;
  - guard: 5.
- **`npm run test:offline`:** the same 45 pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors and 0 warnings. `tsc -p tsconfig.json` is
  also clean.
- **Independent rebuild:** `scripts/verify.py` reads only `data/`'s
  readable summaries and the assumptions file.
  - It rebuilds the path a different way: as cumulative sums (start − Σ
    min(maturing, cap)) instead of a month-by-month loop.
  - For caps of $0, $5B, $25B and $60B it agrees to the cent on the
    starting holdings, the 24-month maturities, the runoff, the holdings
    at month 12 and month 24, the bills at month 24, and the number of
    months the cap is reached.
  - `runoff-load.test.ts` holds its numbers.
- **`npm run dev` in a loopback-only namespace,** driven by headless
  Chromium:
  - the default page showed $0 runoff and $4.49T in 24 months;
  - clicking the $25B preset showed $583.60B runoff and $3.90T;
  - there were 0 non-loopback requests and 0 console errors.
