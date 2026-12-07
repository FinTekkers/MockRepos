# collateral-margin

A **starter project** for collateral management. It values a pool of
posted US Treasuries against each counterparty's exposure and works out the
margin call or return. It is a starting point, not a finished product. The
logic is small, tested and marked **"Extend here"** where it stops.

- The posted Treasuries are real. Their security records come from
  Security.Search, and their FedInvest end-of-day prices on **18 and 25 Nov
  2026** come from Price.Search. Both were recorded from the FinTekkers box
  and are served by a mock gRPC server.
- **The counterparties, exposures, face amounts, thresholds, minimum
  transfer amounts, rounding and the haircut schedule are illustrative.**
  They are invented for the example (`data/agreements.json`,
  `data/haircuts.json`), not FinTekkers or market data.
- The page shows each counterparty's exposure against its collateral, the
  call or return amount, each pool's positions and the change between the
  two dates.

This is not a copy of a live fintekkers.org page. It follows the
`yield-curve/` layout (itself from `sigma-moves/`), and its mock services
and gRPC client are copied from there.

## Run it

Requirements: Node 20 or later (tested on 22). **`npm install` is the only
step that may use the network.**

```sh
npm install
npm run dev        # mock gRPC server + web app, loopback only
```

| What | Where |
| --- | --- |
| Web page | http://127.0.0.1:5199 (`WEB_PORT`) |
| Mock gRPC (Security, Price) | 127.0.0.1:50076 (`MOCK_GRPC_ADDR`) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests for the margin logic, coupon accrual and formatting, the mock services and the page load over loopback gRPC, with the offline guard loaded. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `svelte-kit sync` + `svelte-check` on the web app. |
| `npm run mock` / `npm run web` | Starts one half only. |
| `npm run record` | Re-records `data/` from the live services (FinTekkers box only). |

## Offline

As in every MockRepos project: `shared/offline-guard.mjs` is preloaded by
vitest and by every process `npm run dev` starts, so any non-loopback
socket, DNS lookup or fetch throws. `mock-services/test/offline-guard.test.ts`
checks the guard, and `npm run test:offline` runs the suite in a
loopback-only namespace (`unshare -rn` or `sudo -n unshare -n`). Fonts are
`@fontsource` packages from `node_modules`.

## Layout

```
data/
  securities.jsonl        the 12 pool Treasuries (SecurityProto, base64)       7.7 KB
  prices/2026-11-18.jsonl their FedInvest prices on 18 Nov (PriceProto)         2.9 KB
  prices/2026-11-25.jsonl their FedInvest prices on 25 Nov                      2.9 KB
  index.json              when and from where it was recorded
  agreements.json         ILLUSTRATIVE counterparties, exposures, terms, posted faces
  haircuts.json           ILLUSTRATIVE haircut schedule
shared/ledger.ts          the one loader for @fintekkers/ledger-models
shared/offline-guard.mjs  blocks non-loopback network use
mock-services/src/        store, services (Security.Search, Price.Search), server
web/src/lib/margin/       margin.ts (the starter logic), bond.ts (accrued), dates.ts, format.ts, types.ts
web/src/lib/server/       grpc.ts (clients + request builders), treasuries.ts (page load)
web/src/routes/           +page.server.ts, +page.svelte, +layout.svelte (reduced shell)
web/src/tests/            margin, bond, format, page-load
scripts/                  dev.mjs, test-offline.sh, record.ts
```

The dependencies are `@fintekkers/ledger-models` 1.1.77 (pinned, the same
version as the other folders), `@grpc/grpc-js`, `google-protobuf`,
`decimal.js` and `@fontsource/ibm-plex-*`. The dev dependencies are
SvelteKit, Vite, vitest, svelte-check and tsx.

## Data

`data/securities.jsonl` and `data/prices/*.jsonl` were recorded on
2026-12-07 by `scripts/record.ts`. It sends the page's own requests straight
to ledger-service (127.0.0.1:8082) and price-service (127.0.0.1:8083):

| Request | Live result | Kept |
| --- | --- | --- |
| Security.Search, PRODUCT_TYPE TBILL / TREASURY_NOTE / TREASURY_BOND | 1,719 / 1,135 / 158 | the 12 CUSIPs posted in `agreements.json` |
| Price.Search, every price stamped 25 Nov 2026 | 991 | 12 |
| Price.Search, every price stamped 18 Nov 2026 | 984 | 12 |

Each line holds readable summary fields plus `proto`, the message's bytes
unchanged. A test checks that the summary fields match the proto. FedInvest
end-of-day prices stop after 25 Nov 2026, so 25 Nov is the latest usable
date. The same prices are in `yield-curve/data`.

### Mocked RPCs

| RPC | Request the page sends |
| --- | --- |
| `SecurityService.Search` | PRODUCT_TYPE EQUALS "TBILL", "TREASURY_NOTE", "TREASURY_BOND" (one call each) |
| `PriceService.Search` | date_range [D 00:00Z, D 23:59:59Z], limit 10,000 (one call per date) |

The services (`mock-services/src/services.ts`) are yield-curve's, unchanged.
They follow the live services' filters, limits, warnings and errors, and
the server ends a failed stream with `call.emit("error", …)`. Every other
RPC answers UNIMPLEMENTED.

### The illustrative pool (`data/agreements.json`)

We are the secured party: each counterparty owes us its exposure and has
posted these Treasuries to us. The pools are the same on both dates.

| Counterparty | Exposure 18 / 25 Nov | Threshold | MTA | Rounding | Posted |
| --- | --- | --- | --- | --- | --- |
| A (short-dated) | 61.0mm / 62.5mm | 0 | 250,000 | 10,000 | bill Jan-27, 4.5% May-27, 4.25% Jan-28, 4.125% Jul-29 |
| B (intermediate) | 44.0mm / 44.0mm | 1,000,000 | 500,000 | 100,000 | 3.5% Dec-28, 4% Jan-31, 4.125% Feb-36, 4.375% Feb-38 |
| C (long-dated) | 33.0mm / 31.0mm | 2,000,000 | 500,000 | 100,000 | 4.25% Nov-34, 5% May-45, 4.75% Feb-56, 2% Feb-50 |

The haircut schedule (`data/haircuts.json`) is bills ≤ 1y 0.5%; notes ≤ 1y
0.5%, 1–5y 2%, 5–10y 3%; bonds ≤ 1y 0.5%, 1–5y 2%, 5–10y 3%, 10–20y 5%,
20–30y 7%.

## The starter logic (`web/src/lib/margin/margin.ts`)

All amounts are `decimal.js`, rounded to cents half-up, and reach the page
as decimal strings. The maths runs in the server load.

- **Accrued interest** (`bond.ts`): actual/actual, coupon/2 × days since
  the last coupon / days in the period. Coupons are stepped back from
  maturity, and month-end maturities pay on month ends. Bills accrue
  nothing.
- **Market value** = (clean + accrued) / 100 × face, to cents.
- **Haircut**: the first bucket for the product type whose `maxYears` is
  at least the remaining maturity (actual days / 365 from the margin date).
  A boundary belongs to the shorter bucket. Outside every bucket the
  security is ineligible (100% haircut).
- **Collateral value** = Σ market value × (1 − haircut), each position to
  cents.
- **Required** = max(exposure − threshold, 0). **Excess** = collateral
  value − required.
- **Call / return:** a deficit is a call on the counterparty, an excess a
  return to it. Either is made only if it is at least the minimum transfer
  amount. Then a call is rounded **up** and a return **down** to the
  rounding unit (ISDA CSA style).
- **Change:** later date minus earlier, per counterparty, for exposure,
  market value, value after haircut, excess and the signed call/return
  (+ call, − return).

Simplifications: the pool is fixed across the dates, so a call made on
18 Nov is not carried into 25 Nov. There are no independent amounts, cash
collateral or concentration limits. Exposure is one-way (they owe us).
Valuation is on the price date, with no settlement lag.

### Results

| | 18 Nov 2026 | 25 Nov 2026 |
| --- | --- | --- |
| A | deficit 1,631,372.88 → **call 1,640,000** | deficit 3,003,549.96 → **call 3,010,000** |
| B | deficit 811,422.40 → **call 900,000** | deficit 176,948.12, under the 500,000 MTA → none |
| C | excess 1,552,766.97 → **return 1,500,000** | excess 4,430,369.04 → **return 4,400,000** |

Treasury prices rose over the week, so every pool gained value (A +127,822.92,
B +634,474.28, C +877,602.07 after haircuts). The exposures moved too.

## Verification

One position worked by hand: $20mm 91282CKR1 (4.5%, 15 May 2027) on 25 Nov
2026 at 100.0625.

| Step | Working | Result |
| --- | --- | --- |
| Coupon period | 15 Nov 2026 → 15 May 2027 | 181 days |
| Accrued per 100 | 2.25 × 10 / 181 | 0.124309 |
| Market value | 20,000,000 × 100.186809 / 100 | 20,037,361.88 |
| Remaining maturity | 171 days / 365 = 0.47y → note 0–1y | 0.5% haircut |
| After haircut | 20,037,361.88 × 0.995 | 19,937,175.07 |

Counterparty A on 25 Nov: the four positions give 59,496,450.04 after
haircuts. Against the required 62,500,000 that is a deficit of
3,003,549.96, which rounds up to 10,000s as a call of 3,010,000.

The whole result table, all six counterparty-days, was also re-computed
independently in Python (`decimal`, `datetime`) from the `data/` files.
That covers every position's accrued interest, market value, bucket and
value, plus the excess, MTA and rounding, and it matches to the cent. The
tests assert those values.

## Extend here

- Carry settled calls into the next day's pool, and add independent
  amounts, cash collateral, concentration limits, eligibility per
  counterparty and two-way exposure (`margin.ts`).
- Odd first coupons, TIPS and FRNs (`bond.ts`).
- More dates: add them to `MARGIN_DATES` and record, take exposures from a
  risk system, or serve the calls as JSON (`lib/server/treasuries.ts`).

## Tests (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 6 files, 53 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 6 files, 53 tests passed |
| `npm run check` | svelte-check: 0 errors, 0 warnings |

`npm run dev` served the page with the guard loaded. It was checked with
curl and a headless-browser screenshot.
