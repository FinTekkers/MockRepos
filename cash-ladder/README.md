# cash-ladder

A **starter project**: a 10-year cash-flow ladder for the Federal Reserve's
SOMA Treasury holdings.

It projects every coupon and principal payment the holdings are scheduled
to make, month by month, for the next ten years. The page shows a stacked
bar chart (principal and coupons), a drill-down into one month's cash
flows, the monthly table with a running total, the largest months, and what
was left out.

This folder is not a copy of a live page. It is a starting point built on
the same pattern as the other folders: recorded data, a mock gRPC backend
and a small SvelteKit page. Nothing needs a database or the network at run
or test time. The logic is deliberately small, and the places to build on
are marked **"Extend here"** in the code. The layout is copied from
`risk-limits/`, without Price.Search and Valuation.RunValuation. The SOMA
Position.Search follows `soma/`.

## Run it

You need Node 20 or later (tested on 22.23). **`npm install` is the only
step that may use the network**, to fetch packages from the public npm
registry. Every other command runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app | http://127.0.0.1:5196/ (`WEB_PORT` to change); `?month=YYYY-MM` picks the month to drill into |
| Mock gRPC server (Position, Security) | 127.0.0.1:50073 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests, with the offline guard loaded. Covers the ladder functions, the mock services (in-process and over loopback), the page's load over a loopback mock (checked against an independent Python rebuild), the page rendered in jsdom, and the guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/`. It needs the live ledger-service, and it is the only command allowed to leave loopback. |
| `python3 scripts/verify.py` | The independent check (see Verification). |

## What the page shows

- **Header:** the portfolio, the as-of date and the number of positions,
  plus the 10-year totals: everything, principal and coupons.
- **Cash flows by month:** 120 stacked bars, principal at the bottom and
  coupons on top.
  - The five largest months are linked above the chart.
  - Hovering over a bar shows the month's figures.
  - Clicking a bar opens that month below the chart.
- **The month:** every cash flow in the month, largest first, with its
  date, CUSIP, type, whether it is a coupon or principal, and the amount.
  The exact dollar amount is in the cell's tooltip.
- **Monthly ladder:** coupons, principal, total, cumulative total and the
  number of cash flows for each month. Each month links to its drill-down.
- **Not projected:** the cash row and the eight FRNs (their principal stays
  in the ladder).

With the recorded data (as of 2 Dec 2026, 120 months from Dec 2026 to
Nov 2036):

| Figure | Value |
| --- | --- |
| Total, 10 years | $3.71T (principal $2.96T, coupons $744.34B) |
| Largest months | Dec 2026 $229.80B, Feb 2027 $184.08B, Jan 2027 $179.46B, Nov 2027 $103.24B, May 2027 $101.33B |
| Cash flows | 4,475 |

The first months are large because $589B of bills mature within a year.
Feb, May, Aug and Nov have the largest coupon totals, because most notes
and bonds pay on the 15th of those months.

## The starter logic

`web/src/lib/ladder/cashflows.ts` holds plain functions, with no gRPC and
no SvelteKit, each tested on its own.

- **Window:** payments after the as-of date, in the 120 calendar months
  that start with the as-of month. That is 3 Dec 2026 to 30 Nov 2036
  (`windowOf`).
- **Coupon dates** (`couponSchedule`): the dates step back from the
  maturity date in steps of 12 / frequency months (6 months for
  Treasuries). If the security matures on the last day of a month, every
  coupon falls on the last day of its month. This is Treasury's
  end-of-month rule: a note maturing 29 Feb 2028 pays on 31 Aug and on the
  last day of February.
- **Each product type** (`projectHolding`):
  - **T-bills:** the face is paid at maturity.
  - **Notes and bonds:** each coupon is face × rate / 2, and the face is
    paid at maturity. If a first coupon period starts before the dated
    date, that coupon is prorated by actual days. No position in the
    recorded data has one, but the case is tested.
  - **TIPS (projected simply):** the projection uses the indexed principal
    on the as-of date, which is face + `INFLATION_COMPENSATION` from
    Position.Search, and holds it flat. **The stated assumption is zero
    inflation from the as-of date on.** Each coupon is the real rate / 2 ×
    the indexed principal. The principal paid is max(face, indexed
    principal), which is the deflation floor. The 49 TIPS add $109.0B of
    inflation compensation to $279.6B of face.
  - **FRNs (excluded and listed):** the principal at maturity is in the
    ladder. The floating interest is not projected, and the page lists
    each FRN. The 8 FRNs come to $22.9B of face, all maturing by Oct 2028.
  - **Anything else is excluded with a reason:** the cash row, a position
    already matured, a security with no terms, or another product type.
- **Ladder** (`monthlyLadder`, `largestMonths`, `totals`, `flowsInMonth`):
  coupons and principal for each month (every month, including empty
  ones), the cumulative total, the five largest months and one month's
  flows.

Server side, in `web/src/lib/server/`:

- **`holdings.ts`** loads the holdings: Position.Search, then one
  Security.Search per position that has a security and a maturity after
  the as-of date. It turns the coupon-frequency enum into payments a year.
- **`ladder-page.ts`** is the load. It projects once per as-of date, caches
  the result, and applies `?month=`. An unknown month falls back to the
  first month. A failed load comes back as an error the page shows.
- **`data.ts`** reads the as-of date from `data/index.json`
  (`LADDER_AS_OF` overrides it).
- **`grpc.ts`** wraps each RPC in a promise, reading `MOCK_GRPC_ADDR` on
  every call.

### Simplifications

- **Payments are bucketed by their scheduled date.** They are not moved for
  weekends or holidays. So a coupon scheduled for Sunday 31 Jan 2027 counts
  in January, although Treasury pays it on Monday 1 Feb.
- **TIPS assume zero future inflation.** FRN interest is left out.
- **The holdings do not change.** There is no reinvestment, no new
  purchases and no sales. The figures are face and cash amounts, not
  market values.
- **Amounts are JavaScript numbers** (dollars), parsed from the services'
  exact decimal strings.

### Extend here

- Move payment dates to the next business day, using a holiday calendar.
- Project TIPS on an inflation path, from the CPI-U series in
  Price.Search.
- Project FRN interest from the 13-week bill fixings.
- Run the same ladder for another portfolio, or a what-if one with trades
  added.

## Offline: enforced, not just documented

This uses the same three checks as the other folders:

- `shared/offline-guard.mjs` (the same file as `soma/` and `risk-limits/`)
  throws on any socket, DNS lookup or `fetch` that is not loopback.
  - vitest loads it in `setupFiles`.
  - Both processes that `npm run dev` / `start` spawn load it with
    `NODE_OPTIONS=--import`, and the mock server imports it too.
  - `mock-services/test/offline-guard.test.ts` checks that it works.
- `npm run test:offline` (`scripts/test-offline.sh`) runs the tests in a
  network namespace with only loopback up. It uses `unshare -rn`, or
  `sudo -n unshare -n` where that is blocked (as on the FinTekkers box).
- Nothing phones home:
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The fonts come from `@fontsource` in `node_modules`.
  - There are no CDNs or analytics.
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/          ledger.ts (the one loader for @fintekkers/ledger-models), offline-guard.mjs
mock-services/   gRPC server: Position.Search and Security.Search as replays over data/
  src/keys.ts      request keys (SHA-256 of the request bytes) and readable summaries
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions
  src/server.ts    grpc-js wiring
  test/            services in-process and over loopback, data/ vs protos, the guard
web/             SvelteKit app
  src/routes/      +page.svelte, +page.server.ts, reduced +layout.svelte
  src/lib/ladder/  cashflows.ts (the starter logic), format.ts
  src/lib/server/  holdings.ts (the load), ladder-page.ts, data.ts, grpc.ts
  src/components/  LadderChart (SVG stacked bars), MonthFlows, LadderTable, Excluded
  src/tests/       ladder functions, load over loopback, page (jsdom)
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
  verify.py        the independent Python rebuild of the ladder
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers (`Position`, `PositionFilter`, `QueryPositionRequest`, decimal codec) | **1.1.77**, pinned in `package.json`, the same version as the other folders |

There are no `.proto` files. No ui-service code is copied, because there is
no live page. The styling (theme tokens, white cards, mono table body)
follows `soma/` and `risk-limits/`. The chart colours are blue for
principal and orange for coupons.

## Data

Recorded on 7 Dec 2026 at 20:18 UTC from the live ledger-service on the
FinTekkers box (127.0.0.1:8082). The data is **as of 2 Dec 2026**, the
latest weekly H.4.1 date, which is the week `soma/` and `risk-limits/` use.
The portfolio is "Federal Reserve SOMA Holdings".

| File | Contents | Size |
| --- | --- | --- |
| `data/positions.jsonl` | 436 `PositionProto`s from the one Position.Search, in stream order: SECURITY_ID × IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE, with DIRECTED_QUANTITY and INFLATION_COMPENSATION. That is 215 notes, 113 bonds, 50 bills, 49 TIPS, 8 FRNs and the cash row. | 289 KB |
| `data/securities.jsonl.gz` | 435 Security.Search calls (SECURITY_ID EQUALS, one for each position except the cash row): the request, its key and the `QuerySecurityResponseProto`s, plus a readable summary (CUSIP, type, maturity, coupon, frequency, dated date). It is gzipped, as `soma/` gzips its largest file. | 79 KB (0.43 MB unzipped) |
| `data/index.json` | When and where it was recorded, the as-of date, and the Position.Search request (base64 and readable), its response stamp and chunk sizes. The stamp carries ledger-service's 387 "INFLATION_COMPENSATION unavailable" warnings, one for each row that is not a TIPS, as in `soma/`. | 117 KB |

That is 0.48 MB in total.

**A note on `soma/`.** `soma/` recorded the same week on 3 Dec and has 429
positions. The ledger has since loaded 7 more positions for that week and
changed 6, mostly bills. So the totals here differ a little from `soma/`'s
page. `risk-limits/`, recorded on 7 Dec, has the same 436 positions.

- `proto` and `responses` hold the data: the base64 message bytes, exactly
  as the service returned them.
- The other fields are a readable summary. A test checks that they agree
  with the messages, and that each key matches its request.

### Recording

```sh
npm run record     # AS_OF, LEDGER_ADDR to override
```

`scripts/record.ts` runs the page's own `loadHoldings` against the live
ledger-service through a recording proxy on loopback. So every recorded
request is exactly one the page sends.

- It is read only: Search calls, nothing else.
- The only warning it accepts is the "INFLATION_COMPENSATION unavailable"
  warning on a row that is not a TIPS.
- It stops before writing anything if it sees an error, any other warning,
  a TIPS without inflation compensation, or a security with no terms.
- `AS_OF` defaults to the latest Wednesday on or before today.

## Mocked RPCs

Both RPCs are **replays**, matched on the request's exact bytes. Every
other RPC on these services returns `UNIMPLEMENTED`.

- **`fintekkers.services.position_service.Position/Search`**
  (ledger-service) returns the one recorded search, in the recorded chunks.
  - Each response echoes the request.
  - The warnings come on the first response only.
  - Any other search is `INVALID_ARGUMENT`.
- **`fintekkers.services.security_service.Security/Search`**
  (ledger-service) returns the recorded responses for the 435 securities.
  Any other request is `INVALID_ARGUMENT`, naming the security.

A failed stream ends with `call.emit("error", …)`.

## Verification (7 Dec 2026)

- **`npm test`:** 49 tests in 5 files pass, with the guard loaded:
  - ladder functions: 22;
  - mock services: 10;
  - load over loopback: 7;
  - page in jsdom: 5;
  - guard: 5.
- **`npm run test:offline`:** the same 49 pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors and 0 warnings. `tsc -p tsconfig.json`
  (mock-services, scripts, shared) is also clean.
- **Independent rebuild:** `scripts/verify.py` reads only the readable
  summaries in `data/`. It does not use the protos or the TypeScript code.
  - It rebuilds the ladder a different way: it walks every month of the
    window and asks whether that month is a coupon month for each
    security, instead of stepping back from maturity.
  - It agrees to the cent on the totals (coupons $744,342,025,869.28,
    principal $2,963,176,116,012.10), on four sample months and on the
    five largest months.
  - `ladder-load.test.ts` holds its numbers.
- **Hand check:** 912828YS3 (1.75% note, face $54,497,640,800) pays
  54,497,640,800 × 0.0175 / 2 = $476,854,357 on 15 May 2027. A test
  checks this.
- **`npm run dev` in a loopback-only namespace,** driven by headless
  Chromium:
  - the page rendered with 120 bars;
  - clicking the Nov 2027 bar opened `?month=2027-11` (111 cash flows,
    $103.24B);
  - there were 0 non-loopback requests and 0 console errors;
  - curl to www.fintekkers.org failed (no route).
