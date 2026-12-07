# repo-calculator

A **starter project** for repo and reverse repo on US Treasury collateral:
start cash after a haircut or initial margin, ACT/360 repo interest, the
repurchase price, term vs open repos (re-rated daily), coupons passed back
during the term, and a mark-to-market with a margin call. It runs behind a
small REST API. It is a starting point, not a finished product. The logic
is small, tested and marked **"Extend here"** where it stops.

This is not a copy of a live fintekkers.org page, and there is no gRPC
backend and no UI (the same shape as `loan-amortization/`):

- **FinTekkers has no repo model.** `@fintekkers/ledger-models` has no repo
  or financing product type, so there is nothing to record or mock. The
  trade terms are plain JSON (`data/trades.json` and the POST bodies).
- ledger-models is used only for its day-count helper (`dayCount()` with
  `DayCountConventionProto.ACT_360`), for both repo interest and coupon
  accrual.

It keeps the shared MockRepos conventions: `.npmrc`, the offline guard,
`scripts/dev.mjs`, `scripts/test-offline.sh`, and the
`dev`/`start`/`test`/`test:offline`/`check` scripts.

## Run it

Requirements: Node 20 or later (tested on 22). **`npm install` is the only
step that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| REST API | http://127.0.0.1:5198 (`PORT` to change; it binds 127.0.0.1 only) |
| Sample trades | `data/trades.json` (`TRADES_FILE` to change) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (accrued interest, coupon dates, start cash, term and open interest, coupon passing, MTM and margin calls, validation) and the API tests over loopback, with the offline guard loaded. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `tsc --noEmit` over `src/`, `shared/` and `tests/`. |

## Offline

As in `loan-amortization/` and `sigma-moves/`:

- `shared/offline-guard.mjs` is loaded by vitest (`setupFiles`) and by the
  server process `npm run dev` starts (`NODE_OPTIONS=--import`). Any
  non-loopback socket, DNS lookup or fetch throws.
- `tests/offline-guard.test.ts` checks the guard.
- `npm run test:offline` runs the tests in a loopback-only namespace
  (`unshare -rn`, or `sudo -n unshare -n` as on the FinTekkers box).
- The API tests start the server on `127.0.0.1` port 0 and call it with
  `fetch`.

## Layout

```
data/trades.json       four ILLUSTRATIVE sample trades on recorded collateral prices
shared/
  ledger.ts            the one loader for @fintekkers/ledger-models (day count only)
  offline-guard.mjs    blocks non-loopback network use
src/
  repo.ts              the starter logic: start cash, interest, repurchase, coupons, MTM ("Extend here")
  collateral.ts        Treasury coupon dates and accrued interest (actual/actual)
  trade.ts             RepoTrade + parseTrade: the one validator (data file and POST bodies)
  samples.ts           loads data/trades.json through parseTrade
  money.ts             decimal.js money (cents, half-up)
  dates.ts             YYYY-MM-DD parsing, month arithmetic, day count (luxon, UTC)
  api.ts               the REST routes on node:http
  server.ts            listens on 127.0.0.1:5198
tests/                 vitest: collateral, repo, trade, api, offline-guard
scripts/
  dev.mjs              runs src/server.ts under tsx with the guard preloaded
  test-offline.sh      npm test in a loopback-only network namespace
```

Dependencies: `@fintekkers/ledger-models` 1.1.77 (pinned, the same version
as the other folders), `decimal.js`, `luxon`. Dev: tsx, TypeScript, vitest.

## Data (`data/trades.json`, 3.5 KB)

**The trades are illustrative.** The face amounts, repo rates, the 5 bp
spread, haircuts, initial margin and minimum transfer amount are invented
for the examples. They are not FinTekkers trades or market quotes.

What is real, and where it comes from:

| Field | Source |
| --- | --- |
| Collateral CUSIP, coupon, maturity | FinTekkers Security.Search, copied from `yield-curve/data/securities.jsonl` (recorded 2026-12-07 from ledger-service 127.0.0.1:8082) |
| Start clean prices (18 Nov 2026) and MTM prices (25 Nov 2026) | FedInvest end-of-day prices from FinTekkers Price.Search, copied from `yield-curve/data/prices/2026-11-18.jsonl` and `2026-11-25.jsonl` (recorded 2026-12-07 from price-service 127.0.0.1:8083) |
| Open repo rates | SOFR fixings 18 Nov to 3 Dec 2026 plus 5 bp. SOFR comes from `sofr-compounding/data/prices/SOFR.jsonl` (recorded 2026-12-07 from price-service) |

| id | Trade | Collateral, prices 18 → 25 Nov |
| --- | --- | --- |
| `ust-10y-term-repo` | we repo out, 18 Nov → 2 Dec (14 days), 3.92%, 2% haircut | $25mm 91282CPZ8 4.125% 15 Feb 2036, 93.15625 → 95.03125 |
| `ust-2y-reverse-across-coupon` | we lend cash, 18 Nov → 18 Dec (30 days), 3.95%, 102% initial margin; the 15 Dec coupon is passed back | $50mm 91282CPP0 3.5% 15 Dec 2028, 97.46875 → 97.875 |
| `ust-bill-open-repo` | we repo out, open from 18 Nov at SOFR + 5 bp, re-rated daily, 0.5% haircut; the sample closes it on 4 Dec | $100mm 912797WN3 bill 5 Jan 2027, 99.461333 → 99.536472 |
| `ust-30y-reverse` | we lend cash, 18 Nov → 18 Dec, 4.00%, 5% haircut, $100,000 minimum transfer | $20mm 912810UR7 4.75% 15 Feb 2056, 90.0 → 92.875 |

Each sample's `example` holds the open repo's `closeDate` and the MTM
inputs (`valuationDate`, `valuationPrice`, `minimumTransfer`) that
`GET /samples` evaluates.

## The starter logic (`src/repo.ts`)

All money is `decimal.js` (40 digits). Cash amounts are rounded to cents
half-up. Prices are per 100 face. Rates are annual fractions
(`0.0392` = 3.92%).

- **Accrued interest** (`src/collateral.ts`): actual/actual, coupon/2 ×
  days since the last coupon / days in the coupon period. Coupons are
  semiannual, stepped back from maturity (month-end maturities pay on month
  ends). Bills accrue nothing.
- **Collateral market value** = (clean + accrued) / 100 × face, to cents.
- **Start cash** = market value × (1 − haircut), or market value / initial
  margin ratio (102% → MV / 1.02), to cents. The response also gives the
  effective haircut (1 − 1/ratio for a margin ratio).
- **Repo interest**, ACT/360 on the start cash:
  - term: cash × rate × days / 360, rounded once;
  - open: the sum over each calendar day of cash × that day's rate / 360,
    rounded once at the end. A day's rate is the latest fixing on or before
    it, so weekends and holidays (Thanksgiving, 26 Nov) carry the previous
    fixing. The response lists each day. An open repo at one constant rate
    gives exactly the term interest. For an open repo the quote needs a
    `closeDate` (the day it is closed).
- **Repurchase price** = start cash + repo interest. `repurchasePricePer100`
  is the same per 100 face.
- **Coupons during the term** (start excluded, end included) are paid to
  the buyer, who holds the bonds, and passed straight back to the seller on
  the coupon date as a **manufactured payment**. They do not change the
  repurchase price.
- **Cash flows** are listed from our side: + is cash we receive. A repo
  (we sell and buy back) starts with + start cash; a reverse repo starts
  with −.
- **Mark-to-market** on a valuation date at a clean price:
  - exposure = start cash + repo interest accrued to the valuation date;
  - required collateral = exposure / (1 − haircut), or exposure × margin
    ratio;
  - excess = collateral market value − required;
  - a deficit at or above the minimum transfer amount is a **margin call**
    on the seller (cash borrower). An excess at or above it can be
    **returned** to the seller. Below it, nothing moves. `us` says whether
    we deliver or receive.

Simplifications: no holiday calendar (dates are taken as given, and the
start date is also the settlement date); no odd first coupons; the margin
is in collateral market value (no separate haircut on cash margin); one
piece of collateral per trade.

## REST API

All responses are JSON. Errors are `{ "error": "..." }` with 400 (bad
input; the message names the field), 404 (unknown sample or route), 405
(wrong method; with an `Allow` header) or 413 (body over 64 KB).

### `GET /samples`

The sample trades, each with its `quote` and its `mtm`.

```sh
curl -s http://127.0.0.1:5198/samples
```

### `POST /repo/quote`

The body is trade terms (as in `data/trades.json`), or `{"sampleId": ...}`.
Add `closeDate` for an open repo.

- Required: `direction` (`repo` | `reverse`); `collateral` { `cusip`,
  `kind` (`bill` | `note` | `bond`), `coupon` (percent, not for bills),
  `maturityDate`, `face` }; `cleanPrice`; `startDate`.
- Exactly one of `haircut` (0.02) or `initialMargin` (1.02).
- Term: `endDate` and `repoRate`. Open: no `endDate`, and `rateFixings`
  [{ `date`, `rate` }] with the first fixing on or before `startDate`.

```sh
curl -s -X POST http://127.0.0.1:5198/repo/quote -H 'content-type: application/json' \
  -d '{"sampleId":"ust-2y-reverse-across-coupon"}'
```
```json
{ "trade": { … },
  "start": { "date": "2026-11-18", "cleanPrice": "97.46875", "accruedInterest": "1.491803", "dirtyPrice": "98.960553",
             "marketValue": "49480276.64", "haircut": "0.019608", "startCash": "48510075.14" },
  "end": { "date": "2026-12-18", "days": 30, "repoInterest": "159679.00", "repurchasePrice": "48669754.14",
           "repurchasePricePer100": "97.339508", "repoRate": "0.0395" },
  "manufacturedPayments": [ { "date": "2026-12-15", "amount": "875000.00", "paidBy": "buyer (cash lender)", "paidTo": "seller (cash borrower)" } ],
  "cashFlows": [ { "date": "2026-11-18", "amount": "-48510075.14", "what": "start: cash for collateral" },
                 { "date": "2026-12-15", "amount": "-875000.00", "what": "manufactured coupon payment" },
                 { "date": "2026-12-18", "amount": "48669754.14", "what": "end: repurchase price for collateral" } ] }
```

```sh
curl -s -X POST http://127.0.0.1:5198/repo/quote -H 'content-type: application/json' -d '{
  "direction":"repo","collateral":{"cusip":"91282CPZ8","kind":"note","coupon":"4.125","maturityDate":"2036-02-15","face":"25000000"},
  "cleanPrice":"93.15625","startDate":"2026-11-18","endDate":"2026-12-02","repoRate":"0.0392","haircut":"0.02"}'
```

### `POST /repo/mtm`

The body is trade terms plus `valuationDate`, `valuationPrice` (clean, per
100) and an optional `minimumTransfer`. Or send `{"sampleId": ...}`, and any
of those three fields that are missing come from the sample's example.

```sh
curl -s -X POST http://127.0.0.1:5198/repo/mtm -H 'content-type: application/json' \
  -d '{"sampleId":"ust-30y-reverse","valuationPrice":"87.5"}'
```
```json
{ "trade": { … }, "valuationDate": "2026-11-25",
  "collateral": { "cleanPrice": "87.5", "accruedInterest": "1.316576", "dirtyPrice": "88.816576", "marketValue": "17763315.22",
                  "startMarketValue": "18245244.57", "change": "-481929.35" },
  "exposure": { "startCash": "17332982.34", "days": 7, "repoInterestAccrued": "13481.21", "total": "17346463.55" },
  "requiredCollateral": "18259435.32", "excess": "-496120.10", "minimumTransfer": "100000.00",
  "margin": { "action": "call", "amount": "496120.10", "from": "seller (cash borrower)", "to": "buyer (cash lender)", "us": "we receive" },
  "manufacturedPayments": [] }
```

87.5 is a hypothetical stressed price, not a recorded one. At the recorded
25 Nov price (92.875, the sample's default) the same trade shows an excess
of 578,879.90, which can be returned to the seller.

## Verification

The 10-year term repo, worked by hand:

| Step | Working | Result |
| --- | --- | --- |
| Coupon period | 15 Aug 2026 → 15 Feb 2027 | 184 days |
| Days accrued | 15 Aug → 18 Nov | 95 days |
| Accrued per 100 | 4.125 / 2 × 95 / 184 | 1.064878 |
| Dirty price | 93.15625 + 1.064878 | 94.221128 |
| Market value | 25,000,000 × 94.221128 / 100 | 23,555,281.93 |
| Start cash | 23,555,281.93 × 0.98 | 23,084,176.29 |
| Repo interest | 23,084,176.29 × 0.0392 × 14 / 360 | 35,190.54 |
| Repurchase price | 23,084,176.29 + 35,190.54 | 23,119,366.83 |

All four samples' start cash, interest and repurchase prices, the open
repo's daily sum (176,046.01 over 16 days), the 30-year MTM (excess
578,879.90) and the stress call (496,120.10) were also re-computed
independently with Python's `decimal` module and `datetime`. They match the
API to the cent, and the tests assert those values.

## Extend here

Each of these is marked in the source:

- **Calendar:** SIFMA holidays, business-day end dates, no fixing on
  holidays (`src/repo.ts`, `src/dates.ts`).
- **Coupons:** deduct them from the repurchase price or reinvest them,
  instead of a manufactured payment (`src/repo.ts`).
- **Collateral:** odd first coupons, TIPS (index ratio), FRNs, baskets and
  substitution (`src/collateral.ts`).
- **Margin:** thresholds and rounding (see `collateral-margin/`), cash
  margin, a daily MTM run over a book (`src/repo.ts`, `src/api.ts`).
- **Model:** a repo product type in ledger-models (`src/trade.ts`).

## Tests (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 5 files, 52 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 5 files, 52 tests passed |
| `npm run check` | `tsc --noEmit`: no errors |

The curl outputs above were pasted from `npm run dev`, which ran with the
guard loaded.
