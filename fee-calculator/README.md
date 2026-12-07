# fee-calculator

A **starter project** for fund fees: management fees (accrued daily, or
charged quarterly on average or ending AUM) and performance fees (high-water
mark, hard or soft hurdle, catch-up and crystallisation frequency), behind a
small REST API. It is a starting point, not a finished product. The logic is
small, tested and marked **"Extend here"** where it stops.

This is not a copy of a live fintekkers.org page. There is no gRPC backend and
no UI. It follows `loan-amortization/`'s pattern:

- **FinTekkers has no fund-fee model.** There is nothing to record or mock,
  so the inputs are NAV paths in JSON.
- **The sample paths in `data/samples.json` are synthetic.** They are
  invented numbers, labelled in the file and in `GET /samples`. They are not
  market data and not any real fund.
- **ledger-models is used only for its day-count helper.** `dayCount()` and
  `DayCountConventionProto` count days for ACT/365 Fixed and ACT/360, as in
  loan-amortization. Amounts are `decimal.js`.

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
| REST API | http://127.0.0.1:5213 (`PORT` to change; binds 127.0.0.1 only) |
| OpenAPI 3.1 | http://127.0.0.1:5213/openapi.json |
| Sample paths | `data/samples.json` (`SAMPLES_FILE` to change) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (periods, management, performance, validation) and the API tests over loopback, with the offline guard loaded. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `tsc --noEmit` over `src/`, `shared/` and `tests/`. |

## Offline

This works as in `loan-amortization/`:

- `shared/offline-guard.mjs` is loaded by vitest and by the `npm run dev`
  server process, and throws on any non-loopback socket, DNS lookup or fetch.
- `npm run test:offline` runs the tests in a loopback-only namespace.
- The API tests serve on `127.0.0.1` port 0.

## Layout

```
data/samples.json      four SYNTHETIC NAV paths (12 KB)
shared/
  ledger.ts            the one loader for @fintekkers/ledger-models (day count only)
  offline-guard.mjs    blocks non-loopback network use
src/
  navs.ts              NAV path validation, sample loading, { sample | navs } bodies
  periods.ts           calendar buckets (month/quarter/half/year), period splitting
  management.ts        daily accrual; quarterly on average or ending AUM  ("Extend here")
  performance.ts       HWM, hurdle, catch-up, crystallisation, accrual   ("Extend here")
  money.ts             decimal.js, cents, day count, input parsing
  api.ts, openapi.ts, server.ts, errors.ts
tests/                 periods, management, performance, api, offline-guard
scripts/               dev.mjs, test-offline.sh
```

Dependencies: `@fintekkers/ledger-models` 1.1.77 (pinned, as in the other
folders), `decimal.js` and `luxon`. Dev dependencies: tsx, TypeScript, vitest.

## The sample paths (`data/samples.json`, synthetic)

Each path is the total fund NAV with **no capital flows**. It is net of the
management fee and gross of the performance fee. The first observation is
the starting point.

| id | Observations | What it shows |
| --- | --- | --- |
| `loss-then-recovery` | 4 annual (31 Dec 2022 – 2025): $100m, +20%, −10%, +15% | the HWM carried through a loss year |
| `hurdle-year` | 2 (31 Dec 2024 → 2025, 365 days): +9% | hard vs soft hurdle at 8%, and catch-up |
| `monthly-2y` | 25 month-ends (Dec 2023 – Dec 2025), mid-2024 drawdown | monthly / quarterly / annual crystallisation, accruals |
| `daily-2025h1` | 130 weekdays (31 Dec 2024 – 30 Jun 2025), about $250m | daily accrual vs quarterly charging |

## The fee logic

All money is `decimal.js` (40 digits). Fees are rounded to cents half-up.

### Management fee (`src/management.ts`)

- **daily**: each observation accrues prior NAV × rate × days / basis, rounded
  to cents. The basis is ACT/365 Fixed by default, or ACT/360, and a Monday
  accrues 3 days. The accruals are also summed per calendar quarter, which is
  when they would be paid.
- **quarterly**: for each calendar quarter, AUM is either the **average** of
  the quarter's observations or the **ending** (last) one. The fee is
  AUM × rate / 4. If the path starts or ends inside a quarter, the fee is
  pro-rated by covered days / days in the quarter (`partial: true`).

### Performance fee (`src/performance.ts`)

For each crystallisation period (calendar month, quarter, half or year):

| Term | Rule |
| --- | --- |
| NAV | The path's returns applied to what is left after earlier fees: net_t = net_(t−1) × gross_t / gross_(t−1). |
| HWM | The starting NAV (or `highWaterMark`), then the NAV after the last fee that crystallised. **It is never reset**: after a loss the fund must recover before any fee is due. |
| Profit P | NAV before fee − HWM. There is no fee if P ≤ 0. |
| Hurdle H | HWM × hurdle rate × days in the period / 365 (simple, ACT/365, measured on the HWM). |
| no hurdle | rate × P |
| hard hurdle | rate × max(0, P − H): a fee only on the profit above the hurdle. |
| soft hurdle | 0 if P ≤ H, else rate × P: once the hurdle is beaten, the fee is on all the profit. |
| soft + catch-up c | 0 if P ≤ H, else min(rate × P, c × (P − H)). The manager takes c of the profit above the hurdle until it reaches rate × P. c = 1 is a full catch-up. c must be > rate and ≤ 1, and it needs a soft hurdle. |
| Crystallise | The fee (cents) leaves the fund. If a fee was paid, the HWM moves to the NAV after the fee; otherwise it stays where it was. |

Each observation inside a period also has an **accrual**: the same formula at
that date, with the hurdle pro-rated. It reverses if NAV falls, and the last
accrual equals the crystallised fee.

**Equalisation is out of scope.** This starter is a single fund-level series
with no subscriptions or redemptions. With flows between crystallisations, a
single HWM charges some investors for gains they did not get, and lets others
ride free. Real funds fix this with equalisation credits, depreciation
deposits, or a new unit series per subscription. Every performance response
repeats this in `notes`.

Simplifications:
- a hurdle on the HWM only, simple rather than compounding, and not linked
  to an index;
- no clawback, fee cap, HWM reset or loss carry-forward limits;
- the management fee uses calendar quarters and rate / 4.

**Extend here** (marked in the source):
- equalisation or series accounting, an index hurdle (SOFR + x%),
  compounding hurdles, clawbacks (`performance.ts`);
- tiered rates, monthly charging, fees on committed capital
  (`management.ts`);
- auth, saved fund terms, CSV upload (`api.ts`).

## REST API

All responses are JSON. Errors are `{ "error": "..." }`:

| Status | Meaning |
| --- | --- |
| 400 | Bad input; the message names the field |
| 404 | Unknown sample or route |
| 405 | Wrong method; the response has an `Allow` header |
| 413 | Request body over 1 MB |

The two POST routes take either `"sample": "<id>"` or
`"navs": [{ "date": "YYYY-MM-DD", "nav": "..." }, ...]`, not both. Rates are
decimal fractions (`"0.20"` is 20%).

### `GET /samples` and `GET /samples/:id`

`GET /samples` lists the synthetic paths (id, name, frequency, description,
number of observations, first and last). `GET /samples/:id` adds the
observations.

```sh
curl -s http://127.0.0.1:5213/samples
curl -s http://127.0.0.1:5213/samples/loss-then-recovery
```

### `POST /fees/management`

Body fields:
- `annualRate` (required);
- `method`: `daily` (default) or `quarterly`;
- `aum`: `average` (default) or `ending`, quarterly only;
- `dayCount`: `ACT_365_FIXED` (default) or `ACT_360`, daily only.

```sh
curl -s -X POST http://127.0.0.1:5213/fees/management -H 'content-type: application/json' \
  -d '{"sample":"daily-2025h1","annualRate":"0.015","method":"quarterly","aum":"average"}'
```
```json
{ "sample": "daily-2025h1", "method": "quarterly", "annualRate": "0.015", "aum": "average",
  "quarters": [ { "quarter": "2025-Q1", "start": "2025-01-01", "end": "2025-03-31", "observations": 64,
                  "aum": "252963843.62", "coveredDays": 90, "quarterDays": 90, "partial": false, "fee": "948614.41" },
                { "quarter": "2025-Q2", …, "aum": "255730421.63", "fee": "958989.08" } ],
  "totalFee": "1907603.49" }
```

On the same sample:

| Method | Total fee |
| --- | --- |
| Daily accrual | 1,891,827.10 (with a `daily` row per observation) |
| Quarterly on average AUM | 1,907,603.49 |
| Quarterly on ending AUM | 1,918,978.43 |

### `POST /fees/performance`

Body fields:
- `rate` (required);
- `crystallisation`: `monthly`, `quarterly`, `semiannual` or `annual`
  (default);
- `hurdle`: `{ "type": "hard" | "soft", "rate": "0.08" }`;
- `catchUp`;
- `highWaterMark`.

```sh
curl -s -X POST http://127.0.0.1:5213/fees/performance -H 'content-type: application/json' \
  -d '{"sample":"loss-then-recovery","rate":"0.20"}'
```
```json
{ "sample": "loss-then-recovery", "rate": "0.2", "crystallisation": "annual", "hurdle": null, "catchUp": null,
  "initialHighWaterMark": "100000000.00",
  "periods": [ …,
    { "period": "2025", "start": "2024-12-31", "end": "2025-12-31", "days": 365, "startNav": "104400000.00",
      "highWaterMark": "116000000.00", "hurdleAmount": "0.00", "hurdleNav": "116000000.00",
      "navBeforeFee": "120060000.00", "profitOverHwm": "4060000.00", "fee": "812000.00",
      "reason": "rate x profit over the high-water mark", "endNav": "119248000.00",
      "highWaterMarkAfter": "119248000.00", "accruals": [ … ] } ],
  "totalFee": "4812000.00", "finalNav": "119248000.00", "finalHighWaterMark": "119248000.00",
  "notes": [ "Single fund-level series with no capital flows. Equalisation and series accounting (…) are out of scope." ] }
```

```sh
curl -s -X POST http://127.0.0.1:5213/fees/performance -H 'content-type: application/json' \
  -d '{"sample":"hurdle-year","rate":"0.20","hurdle":{"type":"soft","rate":"0.08"},"catchUp":"1"}'
# totalFee 1000000.00 (hard: 200000.00, soft without catch-up: 1800000.00)
curl -s -w ' %{http_code}\n' -X POST http://127.0.0.1:5213/fees/performance -H 'content-type: application/json' \
  -d '{"sample":"hurdle-year","rate":"0.20","catchUp":"1"}'
# {"error": "catchUp needs a soft hurdle"} 400
```

## Hand-worked examples (all in the tests)

**The HWM is not reset after a loss year** (`loss-then-recovery`, 20%, no
hurdle):

| Year | Gross return | NAV before fee | HWM | Fee | NAV after |
| --- | --- | --- | --- | --- | --- |
| 2023 | +20% | 120.00m | 100.00m | 20% × 20m = 4.00m | 116.00m (new HWM) |
| 2024 | −10% | 104.40m | 116.00m | 0 | 104.40m (HWM stays 116m) |
| 2025 | +15% | 120.06m | 116.00m | 20% × 4.06m = 0.812m | 119.248m |

If the HWM had been reset to 104.4m, year 3 would have charged 3.132m.

**Hard vs soft hurdle** (8% on $100m over a 365-day year, 20% rate, so the
hurdle is 8m):

| Year return | Hard | Soft | Soft + 100% catch-up | Soft + 50% catch-up |
| --- | --- | --- | --- | --- |
| +7% | 0 | 0 | 0 | 0 |
| +9% | 20% × 1m = 0.2m | 20% × 9m = 1.8m | min(1.8m, 1m) = 1.0m | 0.5 × 1m = 0.5m |
| +20% | 20% × 12m = 2.4m | 4.0m | min(4m, 12m) = 4.0m (caught up) | – |

**Management fee:**
- $100m at 1.5% from Friday to Monday accrues 3 days:
  100m × 0.015 × 3/365 = 12,328.77. ACT/360 gives 12,500.00.
- Ending AUM of $120m at 1% is 300,000 for the quarter.
- A path that ends 45 days into a 91-day quarter is charged 45/91 of the
  quarter: 123,626.37.

## Tests (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 5 files, 49 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 5 files, 49 tests passed |
| `npm run check` | `tsc --noEmit`: no errors |

- **Hand-worked:** every example above. Also: monthly crystallisation locks
  in a fee at a peak that annual crystallisation never charges, and the
  soft-hurdle cliff compared with the catch-up's smooth path.
- **Second computation:** an independent Python `Decimal` script, written
  separately from the TypeScript, gives the same values to the cent:
  - daily accrual on `daily-2025h1`: 1,891,827.10;
  - quarterly on average and ending AUM: 1,907,603.49 and 1,918,978.43;
  - quarterly crystallisation with a hard 5% hurdle on `monthly-2y`: total
    2,031,795.70, final NAV and HWM 112,022,034.01.
- Also tested:
  - accruals, including a reversal below the HWM;
  - HWM carry-over across periods with no fee;
  - every validation rule;
  - every route and every 400/404/405/413 case over loopback;
  - the offline guard.

`npm run dev` was started, the curl examples above were run against it with
the guard loaded, and then it was stopped.
