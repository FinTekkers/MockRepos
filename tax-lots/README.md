# tax-lots

A **starter project** for tax-lot accounting on US equities: lot relief by
FIFO, LIFO, HIFO, specific lot and average cost; realized gains split into
short and long term; open lots with unrealized gains at a price; and a
simple wash-sale flag. It runs behind a small REST API. It is a starting
point, not a finished product. The logic is small, tested and marked
**"Extend here"** where it stops.

This is not a copy of a live fintekkers.org page. It follows
`loan-amortization/`: a REST API with no gRPC backend and no UI.

- **The trades are synthetic.** FinTekkers holds no equity trades for a
  retail account, so `data/transactions.json` has 15 made-up buys and sells
  of AAPL, MSFT and NVDA (2024–2026), with made-up prices, fees and marks.
  The file says so at the top, and `GET /transactions` returns
  `"synthetic": true`. **None of these numbers are market data.** The
  tickers are real only so the examples read naturally.
- ledger-models is used only for `TransactionTypeProto`: the loader checks
  each side (BUY/SELL) against that enum. ledger-models also has
  `TaxLotProto` (`open_date`, `open_quantity`, `price`). Lots here are plain
  objects; map them to `TaxLotProto` if this moves to gRPC.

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
| REST API | http://127.0.0.1:5190 (`PORT` to change; it binds 127.0.0.1 only) |
| OpenAPI 3.1 | http://127.0.0.1:5190/openapi.json |
| Trades | `data/transactions.json`, 2.6 KB (`TRANSACTIONS_FILE` to change) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (each method, terms, wash sales, valuation, validation) and the API tests over loopback, with the offline guard loaded. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `tsc --noEmit` over `src/`, `shared/` and `tests/`. |

## Offline

This works the same way as in `sigma-moves/` and `loan-amortization/`:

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
data/transactions.json  15 synthetic trades + synthetic marks (labelled)
shared/
  ledger.ts             the one loader for @fintekkers/ledger-models (TransactionTypeProto only)
  offline-guard.mjs     blocks non-loopback network use
src/
  lots.ts               the core: replay, relief order, realized/unrealized, wash sales, simulate
  transactions.ts       Transaction + parseTransaction (the one validator) and loadBook
  money.ts              decimal.js money (cents, half-up), allocate()
  dates.ts              YYYY-MM-DD, isLongTerm, ±days (luxon, UTC)
  api.ts                the REST routes on node:http
  openapi.ts            GET /openapi.json
  server.ts             listens on 127.0.0.1:5190
tests/                  vitest: lots, dates, transactions, api, offline-guard
scripts/
  dev.mjs               runs src/server.ts under tsx with the guard preloaded
  test-offline.sh       npm test in a loopback-only network namespace
```

The dependencies are `@fintekkers/ledger-models` 1.1.77 (pinned, the same
version as the other folders), `decimal.js` and `luxon`. There is no web
framework.

## The sample trades (`data/transactions.json`, synthetic)

| Ticker | Trades | What they exercise |
| --- | --- | --- |
| AAPL | buys 100 @ 150 (+$1 fee), 50 @ 180, 50 @ 210; sells 120 @ 200 (−$1.20 fee) on 2025-03-05, 40 @ 230 naming lot `aapl-3` | fees in basis and proceeds; one sale split across a long-term and a short-term lot; a specific-lot sale |
| MSFT | buy 40 @ 420; sell all 40 @ 380 on 2025-08-01; buy 40 @ 390 nineteen days later; sell 20 @ 450 | a loss with a repurchase inside 30 days (**wash sale**); a lot that turns long term |
| NVDA | buys 30 @ 80, 110, 140; sell 45 naming two lots; buy 20 @ 175; sell 20 @ 160 | methods giving different answers; a loss sale of the lot bought 18 days earlier (not a wash: it is the lot sold) |

Marks (for `GET /lots`), also synthetic: 2026-11-25, AAPL 235, MSFT 470,
NVDA 180.

## The starter logic (`src/lots.ts`)

All amounts are `decimal.js`. Each lot keeps its remaining total cost in
cents, and every split is done with `allocate()` (pro rata, last part takes
the remainder), so each sale's pieces add up exactly to its proceeds and
each lot's pieces to its cost.

- **Replay:** transactions run in date order (same-day trades in file
  order). A buy opens a lot whose cost is quantity × price + fees. A sale
  relieves lots under the chosen method. The method applies to the **whole
  history**, so under HIFO the lots on hand later are different from FIFO.
- **Methods:**
  - **FIFO:** oldest first. **LIFO:** newest first. **HIFO:** highest cost
    per share first (ties: oldest). On this book LIFO and HIFO happen to
    agree, because each AAPL and NVDA buy was dearer than the last. A unit
    test shows them differing.
  - **SPECIFIC:** the lots the SELL names in `lots`. A sale that names none
    falls back to FIFO (the US default), and each piece reports the
    `selection` actually used.
  - **AVERAGE:** every share of the ticker carries the pool's average cost.
    A sale relieves quantity × average. The shares leave FIFO, which sets
    their holding period (as for US mutual-fund average cost). After a sale
    the remaining cost is spread again, so the average does not change; a
    new buy moves it.
- **Proceeds** = quantity × price − fees, split across the pieces.
- **Short vs long term:** long term when the sale date is after the open
  date's one-year anniversary (held more than a year). A sale on the
  anniversary is short term. A lot opened on 29 Feb has its anniversary on
  28 Feb.
- **Wash-sale flag:** a piece sold at a loss is flagged when the same
  ticker was bought within 30 calendar days before or after the sale date
  (inclusive). The lots that sale itself relieved do not count. Only the
  flag and the replacement buy ids are reported: the loss is **not**
  disallowed or added to the replacement's basis.
- **Unrealized:** market value (quantity × price, in cents) − remaining
  cost, and whether a sale on `asOf` would be short or long term.
- **Simulated sale:** replays the book up to and including the sale date,
  then sells. Nothing is saved. Wash sales also look at buys after the date.

Simplifications: long positions only (no short sales), one account, no
corporate actions (splits, spin-offs), USD only, and no lot-level
adjustments carried from wash sales.

## REST API

All responses are JSON. Errors are `{ "error": "..." }`: 400 bad input (the
message names the field), 404 unknown route, 405 wrong method (with an
`Allow` header), 413 body over 64 KB. `method` is case-insensitive and
defaults to FIFO.

### `GET /lots?method=&asOf=&price=TICKER:PRICE`

Returns open lots with cost, market value and unrealized gain. `asOf`
(default: the marks date) limits the replay and decides the term. `price`
overrides a mark: repeat it or comma-separate it.

```sh
curl -s 'http://127.0.0.1:5190/lots'
curl -s 'http://127.0.0.1:5190/lots?method=AVERAGE&price=AAPL:200,NVDA:100'
```
```json
{ "method": "FIFO", "asOf": "2026-11-25",
  "prices": { "AAPL": { "price": "235.00", "source": "marks 2026-11-25 (synthetic)" }, … },
  "lots": [ { "lotId": "aapl-3", "ticker": "AAPL", "openDate": "2025-02-14", "quantity": "40", "costPerShare": "210.0000",
              "cost": "8400.00", "price": "235.00", "marketValue": "9400.00", "unrealized": "1000.00", "term": "long" }, … ],
  "byTicker": [ …, { "ticker": "NVDA", "quantity": "45", "cost": "7000.00", "averageCost": "155.5556", "marketValue": "8100.00", "unrealized": "1100.00" } ],
  "totals": { "cost": "23200.00", "marketValue": "26900.00", "unrealized": "3700.00", "unrealizedShortTerm": "100.00", "unrealizedLongTerm": "3600.00" } }
```

### `GET /realized?year=&method=`

Returns realized pieces (one per lot a sale touched) and totals. `year`
filters on the sale date (default: all years).

```sh
curl -s 'http://127.0.0.1:5190/realized?year=2025&method=FIFO'
```
```json
{ "method": "FIFO", "year": 2025, "rows": [ …,
    { "saleId": "msft-2", "ticker": "MSFT", "saleDate": "2025-08-01", "lotId": "msft-1", "openDate": "2025-01-15", "quantity": "40",
      "proceeds": "15200.00", "basis": "16800.00", "gain": "-1600.00", "term": "short", "selection": "FIFO",
      "washSale": true, "washSaleBuys": ["msft-3"] }, … ],
  "totals": { "shortTerm": { "proceeds": "21149.80", "basis": "22050.00", "gain": "-900.20" },
              "longTerm":  { "proceeds": "23899.00", "basis": "17401.00", "gain": "6498.00" },
              "total":     { "proceeds": "45048.80", "basis": "39451.00", "gain": "5597.80" }, "washSaleFlags": 1 } }
```

### `POST /simulate-sale`

A what-if sale. `ticker`, `quantity`, `price` and `date` are required;
`fees`, `method` and `lots` (`[{ "lot": "<buy id>", "quantity": "10" }]`)
are optional. Giving `lots` makes the method default to SPECIFIC. The
response compares every method on the same sale.

```sh
curl -s -X POST http://127.0.0.1:5190/simulate-sale -H 'content-type: application/json' \
  -d '{"ticker":"NVDA","quantity":"30","price":"170","date":"2026-12-07"}'
```
```json
{ "sale": { "ticker": "NVDA", "quantity": "30", "price": "170.00", "date": "2026-12-07", "fees": "0.00" }, "method": "FIFO",
  "rows": [ { "lotId": "nvda-3", "quantity": "25", "proceeds": "4250.00", "basis": "3500.00", "gain": "750.00", "term": "long", … },
            { "lotId": "nvda-5", "quantity": "5", "proceeds": "850.00", "basis": "875.00", "gain": "-25.00", "term": "short", … } ],
  "totals": { … },
  "compare": [ { "method": "FIFO", "shortTerm": "-25.00", "longTerm": "750.00", "total": "725.00", "washSaleFlags": 0 },
               { "method": "LIFO", "shortTerm": "0.00", "longTerm": "2250.00", "total": "2250.00", "washSaleFlags": 0 },
               { "method": "HIFO", "shortTerm": "0.00", "longTerm": "2250.00", "total": "2250.00", "washSaleFlags": 0 },
               { "method": "AVERAGE", "shortTerm": "200.00", "longTerm": "1000.00", "total": "1200.00", "washSaleFlags": 0 } ] }
```

### `GET /transactions`, `GET /openapi.json`

The synthetic trades, and a hand-written OpenAPI 3.1 description.

### Errors

```sh
curl -s -w ' %{http_code}\n' 'http://127.0.0.1:5190/lots?method=LOFO'      # 400 method must be one of FIFO, LIFO, HIFO, SPECIFIC, AVERAGE
curl -s -w ' %{http_code}\n' -X POST http://127.0.0.1:5190/simulate-sale \
  -d '{"ticker":"NVDA","quantity":"500","price":"170","date":"2026-12-07"}' # 400 … only 45 are held (short sales are not supported)
```

## Extend here

Each one is marked in the source.

- **Wash sales:** disallow the loss, add it to the replacement lot's basis
  and tack on its holding period; match only up to the replacement
  quantity; substantially identical securities (`flagWashSales`).
- **Relief orders:** tax-aware choices such as losses first or long term
  first (`reliefOrder`).
- **Holding period:** gifted and inherited lots (`isLongTerm`).
- **Data:** load trades from ledger-service (Transaction.Search) instead of
  JSON; corporate actions; more transaction types (`src/transactions.ts`).
- **API:** accounts, auth, persistence, a Form 8949 CSV (`src/api.ts`).

## Verification (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 5 files, 67 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 5 files, 67 tests passed |
| `npm run check` | `tsc --noEmit`: no errors |

- **Worked by hand:** every realized piece in the tests (FIFO AAPL and
  NVDA, HIFO AAPL, SPECIFIC, AVERAGE AAPL, the simulated NVDA sale under
  each method) and the open lots at the marks. The arithmetic is in the
  test comments.
- **Second implementation:** a separate Python script (exact `Decimal`,
  per-share costs, no cent allocation) replayed the book under all five
  methods. Its short- and long-term totals for 2025 and 2026 matched the
  API to the cent. For example, under FIFO 2025 was −900.20 short and
  6,498.00 long; under AVERAGE it was −750.30 short and 3,348.50 long.
- **Tests also cover:** the 30-day window edges (±30 flagged, ±31 not); the
  lot being sold not counting as its own replacement; the anniversary and
  29 Feb rules; specific-lot errors; overselling; cents adding up; every
  400/404/405/413 case; and the offline guard.

`npm run dev` was also started inside the namespace
(`sh scripts/test-offline.sh node scripts/dev.mjs`), where it served
normally. The curl examples above were run against `npm run dev` with the
guard loaded, and their outputs are pasted from that run.
