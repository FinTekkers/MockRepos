# loan-amortization

A **starter project** for loan amortization: mortgages and private loans,
schedules, extra principal and payoff quotes, behind a small REST API. It is
a starting point, not a finished product. The logic is small, tested and
marked **"Extend here"** where it stops.

Unlike the other folders, this is not a copy of a live fintekkers.org page.
There is no gRPC backend and no UI:

- **FinTekkers has no loan model yet.** `@fintekkers/ledger-models` has no
  loan or mortgage product type, so there is nothing to record or mock. The
  loan terms are plain JSON in `data/loans.json`.
- ledger-models is used only for its day-count helpers. Interest between
  dates is counted with `dayCount()` and `DayCountConventionProto` from
  `wrappers/models/security/day_count.js`, the same rules the bond models
  use. JSON carries amounts as decimal strings and dates as `YYYY-MM-DD`, so
  `DecimalValueProto` and `LocalDateProto` are not used. Use them if this
  ever moves to gRPC.

It keeps the shared MockRepos conventions: `.npmrc`, the offline guard,
`scripts/dev.mjs`, `scripts/test-offline.sh`, and the
`dev`/`start`/`test`/`test:offline`/`check` scripts.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| REST API | http://127.0.0.1:5181 (`PORT` to change; it binds 127.0.0.1 only) |
| OpenAPI 3.1 | http://127.0.0.1:5181/openapi.json |
| Loan terms | `data/loans.json` (`LOANS_FILE` to change) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (payment formula, schedules, day count, payoff, fee tiers, validation) and the API tests over loopback, with the offline guard loaded. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `tsc --noEmit` over `src/`, `shared/` and `tests/`. |

## Offline

This works the same way as in `sigma-moves/` (see its README):

- `shared/offline-guard.mjs` is loaded by vitest (`setupFiles`) and by the
  server process `npm run dev` starts (`NODE_OPTIONS=--import`). Any
  non-loopback socket, DNS lookup or fetch throws.
- `tests/offline-guard.test.ts` checks the guard.
- `npm run test:offline` runs the tests in a loopback-only namespace:
  `unshare -rn`, or `sudo -n unshare -n` as on the FinTekkers box.
- The API tests start the server on `127.0.0.1` port 0 and call it with
  `fetch`.

## Layout

```
data/loans.json        the four sample loans (FinTekkers has no loan model yet)
shared/
  ledger.ts            the one loader for @fintekkers/ledger-models (day count only)
  offline-guard.mjs    blocks non-loopback network use
src/
  terms.ts             LoanTerms + parseTerms: the one validator (data file and POST bodies)
  loans.ts             loads data/loans.json through parseTerms
  money.ts             decimal.js money (cents, half-up), day count, accrual, per diem
  dates.ts             YYYY-MM-DD parsing, month arithmetic (luxon, UTC)
  schedule.ts          level payment, schedules, interest-only/balloon, extra principal
  payoff.ts            payoff quotes, prepayment fee tiers, good-through
  api.ts               the REST routes on node:http
  openapi.ts           GET /openapi.json
  server.ts            listens on 127.0.0.1:5181
tests/                 vitest: schedule, payoff, daycount, terms, api, offline-guard
scripts/
  dev.mjs              runs src/server.ts under tsx with the guard preloaded
  test-offline.sh      npm test in a loopback-only network namespace
```

The dependencies are `@fintekkers/ledger-models` 1.1.77 (pinned, the same
version as the other folders), `decimal.js` and `luxon`. Dev dependencies
are tsx, TypeScript, vitest and the type packages. There is no web framework:
the API runs on `node:http`.

## The sample loans (`data/loans.json`)

| id | Loan | Payment | Interest | Payoff accrual |
| --- | --- | --- | --- | --- |
| `mortgage-30y-fixed` | $400,000 at 6.25%, 360 monthly, funded 2026-01-15, first payment 2026-02-15 | $2,462.87 | balance × 6.25% / 12 | 30/360 US |
| `mortgage-15y-fixed` | $300,000 at 5.50%, 180 monthly, funded 2026-06-01 | $2,451.25 | balance × 5.5% / 12 | 30/360 US |
| `personal-5y` | $25,000 at 8.99%, 60 monthly, funded 2026-03-10 | $518.84 | **ACT/365 Fixed**: balance × 8.99% × actual days / 365 | ACT/365 Fixed |
| `bridge-3y-balloon` | $250,000 at 9.50%, interest-only, 12 quarterly, balloon at maturity; **prepayment fee 2% in year 1, 1% in year 2** | ~$5,937.50 nominal | **ACT/360**: actual days / 360 | ACT/360 |

Escrow (taxes and insurance) is ignored. Rates are annual decimal fractions
(`0.0625` is 6.25%), and amounts are decimal strings.

## The maths

All money is `decimal.js` (40 digits) and is rounded to cents half-up. No
amount goes through a JS float.

- **Level payment:** P = L·r / (1 − (1 + r)^−n), where r is the annual rate
  divided by the payments per year (annual / 12 for monthly). P is rounded
  to cents. At a zero rate it is L / n.
- **Mortgage interest** each month is balance × annual / 12, rounded to
  cents, however many days the month has. This is the US fixed-rate
  convention.
- **Private-loan interest** is simple interest between payment dates (from
  funding for the first period): balance × rate × days / basis. The days come
  from ledger-models' `dayCount`, and the basis is 360 for 30/360 and ACT/360
  or 365 for ACT/365 Fixed.
  - The personal loan uses **ACT/365 Fixed**, as US simple-interest
    consumer loans usually do. The payment is still the level payment from
    annual / 12, so months with 31 days pay a little more interest, and the
    final payment absorbs the difference ($533.91 against $518.84).
  - Change `dayCount` to `THIRTY_360_US` for a loan that charges every
    month alike.
- **Schedule rows** are `n, date, payment, interest, principal, balance`
  (plus `extra` when you ask for extra principal).
  - Payment k falls k − 1 periods after the first payment date. A loan paid
    on the 31st clamps to the end of shorter months without drifting.
  - The **last payment pays the whole remaining balance**, so it absorbs the
    rounding and the balance ends at exactly 0.00.
- **Interest-only / balloon:** each period pays only the period's interest.
  The last payment adds the full principal.
- **Extra principal:**
  - `extra` is paid with every payment, and `lump` is paid once, with
    payment number `lumpAt`.
  - Extra principal is capped at the balance.
  - A level loan finishes early. On an interest-only loan, extra principal
    lowers the interest and the balloon.
  - The response adds a `comparison` with the scheduled and actual number of
    payments, `periodsSaved`, `payoffDate` and `interestSaved`.
- **Payoff quote** for a date. It assumes every scheduled payment on or
  before that date was made on time and nothing else was paid.
  - **principal**: the balance after the last payment on or before the
    date. A payment due on the payoff date counts as made.
  - **accruedInterest**: interest on that balance from that payment (or
    from funding) to the payoff date, under the loan's day count.
  - **prepaymentFee**: the first tier whose `withinMonths` the payoff date
    falls inside, counted from funding. It is a rate times the principal
    prepaid. On the anniversary the next tier applies.
  - **total**: principal + accruedInterest + prepaymentFee.
  - **perDiem**: balance × rate / basis, to 4 decimals.
  - **goodThrough**: given `goodThrough=`, interest is accrued to that date
    and the fee is kept at the quote date's tier. The date must fall before
    the next scheduled payment.
  - A date before funding or after maturity is a 400 error.

## REST API

All responses are JSON. Errors are `{ "error": "..." }`:

| Status | Meaning |
| --- | --- |
| 400 | Bad input; the message names the field |
| 404 | Unknown loan or route |
| 405 | Wrong method; the response has an `Allow` header |
| 413 | Request body over 64 KB |

### `GET /loans`

Lists the sample loans and their scheduled payments.

```sh
curl -s http://127.0.0.1:5181/loans
```
```json
{ "loans": [ { "id": "mortgage-30y-fixed", "name": "30-year fixed mortgage, $400,000 at 6.25%",
  "kind": "mortgage", "principal": "400000.00", "annualRate": "0.0625", "payment": "2462.87" }, … ] }
```

### `GET /loans/:id`

Returns one loan's terms and its scheduled payment.

```sh
curl -s http://127.0.0.1:5181/loans/bridge-3y-balloon
```

### `GET /loans/:id/schedule`

Returns the full amortization schedule.

```sh
curl -s http://127.0.0.1:5181/loans/mortgage-30y-fixed/schedule
```
```json
{ "loan": { … }, "payment": "2462.87", "maturityDate": "2056-01-15",
  "rows": [ { "n": 1, "date": "2026-02-15", "payment": "2462.87", "interest": "2083.33", "principal": "379.54", "balance": "399620.46" }, …,
            { "n": 360, "date": "2056-01-15", "payment": "2461.90", "interest": "12.76", "principal": "2449.14", "balance": "0.00" } ],
  "totals": { "payments": "886632.23", "interest": "486632.23", "principal": "400000.00" } }
```

With extra principal (`extra` with every payment, or a one-off `lump` with
payment `lumpAt`):

```sh
curl -s 'http://127.0.0.1:5181/loans/mortgage-30y-fixed/schedule?extra=200'
curl -s 'http://127.0.0.1:5181/loans/mortgage-30y-fixed/schedule?lump=10000&lumpAt=12'
```
```json
"comparison": { "scheduledPayments": 360, "actualPayments": 294, "periodsSaved": 66, "payoffDate": "2050-07-15",
                "scheduledInterest": "486632.23", "totalInterest": "381683.20", "interestSaved": "104949.03" }
```

### `GET /loans/:id/payoff?date=YYYY-MM-DD[&goodThrough=YYYY-MM-DD]`

Returns a payoff quote for the date.

```sh
curl -s 'http://127.0.0.1:5181/loans/bridge-3y-balloon/payoff?date=2026-12-07&goodThrough=2026-12-14'
```
```json
{ "loanId": "bridge-3y-balloon", "payoffDate": "2026-12-07", "paymentsMade": 3,
  "lastPaymentDate": "2026-11-15", "nextPaymentDate": "2027-02-15",
  "principal": "250000.00", "accruedInterest": "1451.39", "interestFrom": "2026-11-15", "interestDays": 22,
  "dayCount": "ACT_360", "prepaymentFee": { "rate": "0.02", "withinMonths": 12, "amount": "5000.00" },
  "total": "256451.39", "perDiem": "65.9722",
  "goodThrough": { "date": "2026-12-14", "interestDays": 29, "accruedInterest": "1913.19", "total": "256913.19" } }
```

For the mortgage on the same date, the quote is principal 396,114.44 plus
22 days of 30/360 interest (1,512.94), so the total is 397,627.38.

```sh
curl -s 'http://127.0.0.1:5181/loans/mortgage-30y-fixed/payoff?date=2026-12-07'
```

### `POST /loans/quote`

Returns a schedule for ad-hoc terms sent in the body. The fields are the
same as in `data/loans.json`.

- `principal`, `annualRate`, `termPeriods` and `fundingDate` are required.
- `kind`, `frequency`, `amortization`, `dayCount`, `firstPaymentDate` and
  `prepaymentFee` are optional (see the defaults in `src/terms.ts`).
- `extra`, `lump` and `lumpAt` are optional extra principal.

```sh
curl -s -X POST http://127.0.0.1:5181/loans/quote -H 'content-type: application/json' \
  -d '{"kind":"mortgage","principal":"400000","annualRate":"0.0625","termPeriods":360,"fundingDate":"2026-01-15"}'
curl -s -X POST http://127.0.0.1:5181/loans/quote -H 'content-type: application/json' \
  -d '{"principal":"18000","annualRate":"0.075","termPeriods":36,"fundingDate":"2026-12-07","extra":"100"}'
```

### `GET /openapi.json`

Returns a hand-written OpenAPI 3.1 description of the routes above.

```sh
curl -s http://127.0.0.1:5181/openapi.json
```

### Errors

```sh
curl -s -w ' %{http_code}\n' http://127.0.0.1:5181/loans/nope                                   # 404 no loan with id nope
curl -s -w ' %{http_code}\n' 'http://127.0.0.1:5181/loans/personal-5y/payoff?date=2031-04-01'   # 400 date is after the loan matured (2031-03-10)
curl -s -w ' %{http_code}\n' 'http://127.0.0.1:5181/loans/personal-5y/payoff'                   # 400 date is required
```

## Extend here

These are starting points. Each one is marked in the source.

- **Loan model:** move the terms into ledger-models when it has a loan
  product type (`src/terms.ts`, `src/loans.ts`).
- **Payment history:** payoff quotes assume the schedule was paid on time.
  Feed in actual payments, late fees, escrow and release fees
  (`src/payoff.ts`).
- **Mortgage details:** odd-days interest at closing, ARMs and rate resets,
  365/366 bases (`periodInterest` in `src/schedule.ts`).
- **More frequencies** (semiannual, annual, biweekly): add them to
  `MONTHS_PER_PERIOD` in `src/terms.ts`.
- **API:** auth, persistence (`POST /loans`), pagination (`src/api.ts`).

## Tests (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 6 files, 92 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 6 files, 92 tests passed |
| `npm run check` | `tsc --noEmit`: no errors |

The tests cover:

- **Payment formula:** $400,000 at 6.25% over 30 years is $2,462.87; $300,000
  at 5.50% over 15 years is $2,451.25; the zero-rate case.
- **Schedules,** for each level loan:
  - principal sums to the loan amount and the final balance is 0.00;
  - payment = interest + principal on every row;
  - only the last payment differs from the level payment;
  - 31st-of-month dates clamp to month end.
- **Interest:** ACT/365 vs 30/360 interest on the personal loan.
- **Interest-only / balloon:** 89- and 92-day ACT/360 quarters, then the
  balloon.
- **Extra principal:** recurring, lump, capped at the balance,
  interest-only.
- **Payoff:**
  - on a payment date vs mid-period (22 days at 30/360);
  - before the first payment and on the funding date;
  - at maturity;
  - with good-through;
  - every 400 case.
- **Fee tiers:** 2% to the day before the first anniversary, 1% on it, 0% in
  year 3.
- **Day count:** 30/360 against actual days across February, a leap year,
  and accrual on each basis.
- **Terms validation:** each bad field, and errors in the data file.
- **API, over loopback:** every route and every 400/404/405/413 case.
- **The offline guard.**

`npm run dev` was also started inside the namespace
(`sh scripts/test-offline.sh node scripts/dev.mjs`), where it served
normally. The curl examples above were run against `npm run dev`, with the
guard loaded, and their outputs are pasted from that run.
