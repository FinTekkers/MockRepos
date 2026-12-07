# frn-coupons

A standalone, offline **starter project** for US Treasury floating rate
notes (FRNs): the daily index from the 13-week bill auctions, the lockout,
daily accruals, past quarterly coupons and the projected next coupon, on
FinTekkers' recorded FRN securities and 13-week bill auction rates.

It is not a copy of a live fintekkers.org page. It follows the same layout
and rules as the other folders: recorded data, a mock gRPC backend, and a
SvelteKit page, with no database and no network access at run or test time.
The logic is deliberately small: plain functions in `web/src/lib/frn/`,
each file with an **"Extend here"** note.

## Run it

Requirements: Node 20 or later (tested on 22). **`npm install` is the only
step that may use the network**, to fetch packages from the public npm
registry. After that, every command runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5209/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50086 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

On the page you pick an FRN (the eight outstanding on 7 Dec 2026, default
91282CNQ0), an **as-of** date (default: the latest recorded auction,
30 Nov 2026) and a face amount (default USD 1,000,000). It shows:

- the FRN's dated, issue and maturity dates, its spread, and the latest
  auction's high rate and index;
- the **projected next coupon** per $100 and on the face amount;
- the **current period's daily table**: each day's auction, high rate,
  index (money market yield), index + spread and daily accrual factor,
  with lockout and projected days marked, and the sum;
- the **past coupons**: payment date, days, average rate, per $100 and on
  the face amount.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (calendar, FRN rules, formatting), the mock services (in-process), reads over loopback gRPC (services and the page's server load, with the hand-checked coupon), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/` from the live services (the only command allowed to leave loopback). |
| `python3 scripts/check-coupon.py` | The independent hand computation (see Verification). |

## The starter logic (`web/src/lib/frn/`)

| File | What it does |
| --- | --- |
| `coupons.ts` | `moneyMarketYield`, `auctionFor`, `paymentDates`, `periods`, `lockoutStart`, `dailyAccruals`, `couponFrom`, and `frnView` (the page's view model: past coupons, current period, projected coupon). |
| `calendar.ts` | Date arithmetic, month-end stepping, Federal Reserve holidays by rule, business days. |
| `format.ts`, `types.ts` | Display helpers and shared types. |

**The rules** (31 CFR Part 356, Appendix B, as this starter reads them):

1. **Index.** The high rate of the most recent 13-week bill auction,
   converted from a discount rate to a simple money market yield on an
   actual/360 basis and rounded to 9 decimals:
   `index = 360·d / (360 − d·91)`. It applies from the calendar day after
   the auction (a Monday auction sets Tuesday onwards).
2. **Lockout.** The two business days before each payment date use the
   index in effect on the day before them. When the payment date is a
   Sunday, as on 31 Jan 2027, the lockout runs Thu 28 to Sat 30 Jan.
3. **Daily accrual** = max(0, index + spread) / 360, rounded to 9 decimals.
4. **Coupon** = the sum of the period's daily accruals × face. The accrual
   period runs from one payment date (inclusive) to the next (exclusive).
   Payment dates are quarterly, stepped back from maturity on month ends
   (31 Jan, 30 Apr, 31 Jul, 31 Oct).
5. **Projection.** The index is known through the latest auction + 7 days,
   because the next weekly auction's rate only applies from the day after
   it. Later days hold the latest index flat.

**Simplifications and choices:**

- **The index is converted to a money market yield.** The task brief said
  "daily index = high rate". The Treasury rule uses the high rate converted
  to a money market yield, so the code does that. `moneyMarketYield` is
  the one place to change if you want the raw rate.
- **Bill term.** Every auction is treated as a 91-day bill. The recorded
  series does not say when a bill ran 90 or 92 days.
- **Payment dates are not adjusted.** A payment date on a weekend is not
  moved to the next business day; the accrual period ends on the nominal
  date.
- **Business days** are weekdays minus the 11 Federal Reserve holidays (no
  SIFMA-only closes).
- **Rounding** of the index and daily factor is to 9 decimals, as in the
  rule. The coupon is not rounded further, and the page shows it to 6
  decimals per $100.
- **Not covered:** accrued interest at issue for reopenings, prices,
  discount margin, and a forward index curve (the projection is flat).

## Data

The data was recorded on 7 Dec 2026, 20:53 UTC, by `scripts/record.ts`
over gRPC: ledger-service on 127.0.0.1:8082 and price-service on
127.0.0.1:8083, with no broker and no key.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the 8 outstanding `TREASURY_FRN` (product type 5) `SecurityProto`s, by CUSIP: 91282CMJ7, CMX6, CNQ0, CPG0, CPX3, CQM6, CRD5, CRS2; and the `T_BILL_13_WEEK_SERIES` (36) security, by `SERIES_ID` "UST_13W_HIGH_DISCOUNT_RATE" | 5.5 KB |
| `data/prices/UST_13W_HIGH_DISCOUNT_RATE.jsonl` | 105 weekly auction high discount rates (percent), 2 Dec 2024 → 30 Nov 2026 | 23 KB |
| `data/index.json` | when and where it was recorded; per FRN: uuid, product type, spread; series summary | 1.7 KB |

That is about 31 KB in total.

- **FRN fields used:** from `bond_details`, the dated, issue and maturity
  dates and the face value (1,000); from `frn_extension.spread`, the
  spread. The spread is in percent (0.159 = 15.9 bp) and the server load
  divides it by 100.
- **Fixings** are stamped at midnight New York (04:00 or 05:00 UTC), so
  their UTC date is the auction date. The auctions are weekly on Mondays,
  or Tuesday after a Monday holiday. The series goes back to 2014, but only
  the window the outstanding FRNs need is recorded (the oldest was dated
  31 Jan 2025). The 7 Dec 2026 auction was not yet loaded.
- **Message lines** are `{"asOf":…, "price":"3.815", "proto":"…"}`.
  `proto` is the data, and a test checks that the readable fields agree
  with it.

## Mocked RPCs

Both RPCs are served on one port; anything else is `UNIMPLEMENTED`. They
are copied unchanged from `fx-revaluation/` and `fx-forwards/` (originally
`sigma-moves/`, which follows ledger-service and price-service-rust).

- **`Security/Search`:**
  - the page uses `IDENTIFIER EQUALS` with `CUSIP` for each FRN and
    `SERIES_ID` for the series;
  - it returns the latest version as of `as_of`;
  - an empty request is `INVALID_ARGUMENT`.
- **`Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - bounds: `as_of`, `date_range` and `horizon`, all inclusive;
  - newest first;
  - `limit` (unset: 1,000 with the default-limit warning; above 10,000
    clamped);
  - `truncated` / `row_cap`;
  - unsupported filters are rejected.
- Errors end the stream with `call.emit("error", …)`.

## Offline

The setup is the same as in the other starters:

- `shared/offline-guard.mjs` (unchanged) blocks any non-loopback socket,
  DNS lookup or fetch. It is loaded in vitest, in both dev processes and
  in the mock server.
- `npm run test:offline` runs the suite in a loopback-only network
  namespace.
- `.npmrc` turns off npm's network extras.
- The fonts come from `@fontsource/*`. There are no CDNs, no analytics and
  no chart library.

## Layout

```
data/                recorded FRN + series securities, auction rates
shared/              ledger.ts (the one ledger-models loader), offline-guard.mjs
mock-services/       Security.Search + Price.Search over data/ (copied), tests
web/src/lib/frn/     the starter logic
web/src/lib/server/  closes.ts (gRPC reads, from fx-revaluation), frn.ts (the server load)
web/src/routes/      +page.svelte, +page.server.ts, reduced +layout.svelte
web/src/tests/       calendar, coupons, format, page-load
scripts/             dev.mjs, test-offline.sh, record.ts, check-coupon.py
```

`@fintekkers/ledger-models` is **1.1.77**, the same version as the other
projects.

## Verification (7 Dec 2026)

- **`npm test`:** 6 files, **45 tests pass**:
  - calendar 5, coupons 12, format 1, page-load 7;
  - services 15, offline guard 5.
- **`npm run test:offline`:** 45 pass, through `sudo unshare -n`.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with 0 non-loopback requests, 0
    failed requests and 0 console errors;
  - 91282CNQ0 showed the 31 Oct 2026 coupon as 1.047989 per $100 (USD
    10,479.89 on 1,000,000), and the projected 31 Jan 2027 coupon as
    1.120423 per $100.
- **Hand-checked past coupon.** `scripts/check-coupon.py` is a separate
  Python `decimal` implementation that shares no code with the starter. It
  reads `data/` and works out 91282CNQ0's coupon paid 31 Oct 2026:
  - the accrual period is 31 Jul → 31 Oct 2026, 92 days, spread 0.159%;
  - 31 Jul uses the 27 Jul auction at 3.815%: 360 × 0.03815 / (360 −
    0.03815 × 91) = 0.038521481;
  - 31 Oct is a Saturday, so Thu 29 and Fri 30 Oct are locked at 28 Oct's
    index, from the 26 Oct auction (4.050% → 0.040918907);
  - the sum of the daily accruals is 0.010479890, which is **1.047989 per
    $100**.

  `page-load.test.ts` checks that the starter gives the same number.
  `coupons.test.ts` checks the rules against small worked examples, e.g.
  a 4% discount rate gives an index of 0.040408576.
- **Not cross-checked against TreasuryDirect's published daily index**:
  that needs the network. Compare a few days against TreasuryDirect before
  relying on the numbers.
