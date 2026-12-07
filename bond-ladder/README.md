# bond-ladder

A standalone, offline **starter project** for a Treasury bond ladder. An
investor enters:

- the amount to invest;
- the year of the first rung;
- the number of rungs (one maturity per year);
- how to size the rungs: **equal par**, or **equal annual cash flow**.

The project picks a Treasury note, bond or bill for each year from
FinTekkers' recorded FedInvest closes on **25 Nov 2026**. It then works out
the cost, the cash the ladder pays each calendar year (coupons plus
maturing principal) and the ladder yield (the IRR of those cash flows). A
small page shows the inputs, the rung table and an annual cash-flow chart.

This is not a copy of a live fintekkers.org page. It is a starting point
that follows the same layout and rules as the other folders: recorded data,
a mock gRPC backend and a SvelteKit page, with no database and no network
access at run or test time. The logic is plain functions in
`web/src/lib/ladder/ladder.ts`, with an **"Extend here"** note.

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
| Web app (the page) | http://127.0.0.1:5211/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50088 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

**Inputs.** The defaults are $100,000, a first rung in 2027, 5 rungs and
equal par. The ladder is rebuilt in the browser whenever an input changes.

**What the page shows:**

- a summary line;
- four tiles: cost, money left over, ladder yield, and the average cash
  per rung year;
- a rung table: year, CUSIP, type, coupon, maturity, clean, dirty, yield,
  face and cost, with totals;
- a stacked bar chart of the cash each calendar year (principal and
  coupons), with a table of the same numbers.

If the input is invalid, or no Treasury matures in a rung's year, the page
shows "Unavailable: …" with the reason.

| Script | What it does |
| --- | --- |
| `npm test` | Runs the ladder unit tests on the recorded prices, the mock services in-process, the page's server load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | Runs `npm test` inside a network namespace with only loopback up. |
| `npm run check` | Runs svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/` for the ladder date. It needs the live services and is the only command allowed to leave loopback. |
| `python3 scripts/verify.py` | Runs an independent check of the default ladder (see Verification). |

## The starter logic (`web/src/lib/ladder/ladder.ts`)

1. **Usable prices.** These come from `pricedOn` in yield-curve's
   `select.ts`. It drops matured securities, securities not yet issued,
   FedInvest's 100 placeholder for a security listed in the last 14 days,
   and repeat listings.
2. **A rung per year.** Of the securities maturing in year Y, the rung is
   the one maturing **closest to the ladder date's anniversary**: 25 Nov Y,
   so the rungs sit about a year apart. When several issues mature on that
   same day, the **highest yield** wins. For example, three notes mature on
   30 Nov 2027, and 91282CFZ9 at 4.608 % beats 4.587 % and 4.581 %.
   - A first rung in 2026 picks the 27 Nov 2026 bill.
   - The last possible rung year is 2056.
3. **Sizing.**
   - **Equal par** buys the same face amount in every rung.
   - **Equal annual cash flow** sets the face amounts so every rung year
     pays the same total cash. A rung year's cash is the coupons of every
     rung still alive plus the principal (and coupons) of the rung
     maturing that year. It is solved from the last rung back: rung y's
     face covers whatever the later rungs' coupons leave short of the
     target in year y. If the later coupons alone would exceed the target,
     the page says equal cash flow is not possible. That does not happen
     with real Treasuries even at 30 rungs.
   - Both scale to the amount invested.
4. **Money.**
   - Face is bought in **$100 multiples** (TreasuryDirect's minimum and
     increment), rounded down, so a little cash is left over.
   - Cost is face × dirty price (clean + ACT/ACT accrued). The buyer pays
     the accrued interest and receives the full next coupon.
5. **Cash flows.** Every coupon and principal payment, by date and by
   calendar year. The years run from 2026 (coupons paid after 25 Nov) to
   the last rung's year.
6. **Ladder yield.** The IRR of −cost on 25 Nov 2026 plus every dated flow,
   compounded semiannually with t = actual days / 365 (the yield-curve
   convention). That makes it comparable with Treasury yields. For a single
   note, it agrees with the note's street yield to within 0.1 bp.

Yields per rung use yield-curve's `bond.ts`, copied unchanged: street
yield for notes and bonds, bond-equivalent yield for bills.

**Simplifications to know about:**

- Settlement is the price date, with no T+1.
- FedInvest prices are single end-of-day prices, so there is no bid/ask
  and there are no fees.
- Cash from matured rungs is not reinvested, and income is not taxed.
- The equal-cash target is met only to within the $100 rounding: rung-year
  totals differ by up to about $100.
- Rung years before the first rung (and 2026) get only coupons. They are
  shown but not equalised.

## Offline: enforced, not just documented

This is the same setup as `yield-curve/` and `sigma-moves/`.

- **Guard.** `shared/offline-guard.mjs` is copied unchanged. It is loaded
  by vitest (`setupFiles`), by both processes `npm run dev` starts
  (`NODE_OPTIONS=--import`) and by the mock server.
- **Namespace.** `npm run test:offline` uses `unshare -rn`, or on the
  FinTekkers box `sudo -n unshare -n`, dropping back to the calling user.
- **Nothing phones home.** `.npmrc` turns off npm's notifier, funding and
  audit. The fonts come from `@fontsource/*`. The chart is plain SVG
  (`web/src/components/CashFlowChart.svelte`). The servers bind to
  127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (copied from yield-curve; see Data)
shared/          ledger.ts, offline-guard.mjs (from yield-curve)
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory (from yield-curve)
web/
  src/routes/      +page.svelte (inputs, rungs, cash flow), +page.server.ts, reduced +layout.svelte
  src/components/  CashFlowChart.svelte (stacked SVG bars with a tooltip)
  src/lib/ladder/  ladder.ts (the starter logic), format.ts (money)
  src/lib/curve/   dates, bond (yields), select (usable prices), format, types: from yield-curve
  src/lib/server/  grpc.ts (clients + request builders), treasuries.ts (the server load)
  src/tests/       ladder and page-load tests, fixtures
scripts/         dev.mjs, test-offline.sh, record.ts, verify.py
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned in `package.json` (the same version as the other projects); loaded only through `shared/ledger.ts` |
| `yield-curve/` (this repo) | the data, layout, `shared/`, `mock-services/`, scripts and styling, plus `lib/curve/` (yields, usable prices) and the server load |
| FinTekkers ledger-service (Security.Search), price-service (Price.Search) | live on the FinTekkers box, recorded by yield-curve on 7 Dec 2026 |

## Data

The data was **copied unchanged from `yield-curve/data/`** (byte for byte).
`scripts/record.ts` recorded it on 7 Dec 2026 at 19:59 UTC from
ledger-service on 127.0.0.1:8082 and price-service on 127.0.0.1:8083. The
same recorder is here, trimmed to the one ladder date.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | 405 `SecurityProto`s: the nominal Treasuries (TBILL 1, TREASURY_NOTE 2, TREASURY_BOND 3) priced on 25 or 18 Nov 2026. 2 of them are priced only on 18 Nov and go unused here. | 261 KB |
| `data/prices/2026-11-25.jsonl` | 414 `PriceProto`s: FedInvest closes stamped 25 Nov 2026 00:00 UTC (403 securities; 11 listed twice) | 99 KB |
| `data/index.json` | where the data came from, with live and kept counts | 0.6 KB |

That is about 360 KB in total. yield-curve's 18 Nov file was not copied.
Each line is `{readable summary…, "proto": "<base64>"}`, and a test checks
that the summary agrees with `proto`.

- **Trimmed.** The live searches return 3,012 Treasuries and 991 prices on
  25 Nov (including TIPS, FRNs, equities, FX and rates). Only the nominal
  Treasuries and their prices were kept.
- **Date.** FedInvest end-of-day prices in FinTekkers stop after 25 Nov
  2026, so that is the ladder date.

## Mocked RPCs

Both RPCs are served on one port, and every other RPC returns
`UNIMPLEMENTED`. The services are `yield-curve/`'s, unchanged.

- **`Security/Search`.**
  - The page sends `PRODUCT_TYPE EQUALS` "TBILL", "TREASURY_NOTE" and
    "TREASURY_BOND", one call each.
  - It also supports `IDENTIFIER`, `SECURITY_ID`, `ASSET_CLASS`,
    `SECURITY_ISSUER_NAME` and `uuIds`.
  - It returns the latest version as of `as_of`.
  - An empty request gets `INVALID_ARGUMENT`, and so does a timestamp
    without a zone. Other filters get `UNIMPLEMENTED`.
- **`Price/Search`.**
  - The page sends a `date_range` covering 25 Nov 2026 (UTC) with
    `limit` 10,000 and no security filter.
  - It follows price-service-rust's rules: `SECURITY_ID` / `AS_OF`
    filters, the default limit of 1,000 with a warning, `truncated` /
    `row_cap`, newest first.
  - It rejects unsupported filters.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **43 tests pass**, with the guard loaded: ladder
  19, page-load 3, services 16, offline guard 5.
- **`npm run test:offline`:** the same 43 tests pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page (98 requests) with **0 non-loopback
    requests, 0 failed requests and 0 console errors**, and the IBM Plex
    fonts loaded;
  - the default summary read "5 rungs 2027–2031 · cost $99,532.07 · ladder
    yield 4.614%";
  - switching to equal annual cash flow with 10 rungs and $250,000 gave
    "10 rungs 2027–2036 · cost $249,430.89 · ladder yield 4.717%", with
    every rung year paying about $31,500–31,600.
- **Independent check, `scripts/verify.py`.** This is separate Python. It
  reads data/'s summary fields, picks the rungs itself, builds its own
  schedules and ACT/ACT accrued interest, and solves the IRR by secant.
  For $100,000, 2027, 5 rungs, equal par, it agrees with the TypeScript
  exactly:
  - rungs 91282CFZ9, 91282CDL2, 91282CMA6, 91282CJM4 and 91282CLZ2, each
    maturing 30 Nov 2027–2031;
  - $20,000 face each, cost **$99,532.07**, left over $467.93,
    IRR **4.614260 %**;
  - cash by year: 2026 $1,800 · 2027 $23,600 · 2028 $22,825 ·
    2029 $22,525 · 2030 $21,700 · 2031 $20,825.

  These figures are pinned in `ladder.test.ts` and `page-load.test.ts`.
- **Identities.**
  - The flows discounted at the IRR equal the cost.
  - The IRR lies between the lowest and highest rung yield.
  - The unrounded equal-cash weights pay exactly 1 in every rung year.
  - The IRR of −100 now and 105 in a year is 2·(√1.05 − 1).
  - A one-rung ladder's IRR is within 0.1 bp of the note's yield.
