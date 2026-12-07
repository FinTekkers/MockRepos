# trade-blotter

A **starter project**: a trade entry blotter.

Enter a trade (security lookup, buy or sell, quantity, price, trade date,
settle date), have it validated, book it into a mock ledger with
`Transaction.CreateOrUpdate`, and see the blotter and the positions that
result (`Transaction.Search`, `Position.Search`).

It is not a copy of a live page. It is a starting point built on the
MockRepos pattern: recorded data, a mock gRPC backend, and a small SvelteKit
page. Nothing needs a database or the network at run or test time. The logic
is deliberately small. The places to build on are marked **"Extend here"**
in the code.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network**, to fetch packages from the public npm
registry. After that, every command runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app | http://127.0.0.1:5200/ (`WEB_PORT` to change) |
| Mock gRPC server (Security, Price, Portfolio, Transaction, Position) | 127.0.0.1:50077 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the calendar, validation and position functions, the mock services (in-process and over loopback), the page's load and book action over a loopback mock, the page in jsdom, data/ vs its protos, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `tsc` (shared, mock-services, scripts) and svelte-check (web). |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/`. It needs the live services and is the only command allowed to leave loopback. |

## What the page shows

- **Header:** the portfolio, the number of trades and positions, the
  market value, and today's date in New York (the trade date's default).
- **New trade:** the entry form.
  - **Security:** type a CUSIP or ticker; the list suggests the universe.
    The server looks it up with `Security.Search` (a CUSIP-shaped value is
    searched as a CUSIP, anything else as an exchange ticker) and its last
    price with `Price.Search`.
  - **Settle date** fills in with the product's regular-way date as you
    pick the security or change the trade date, until you edit it. Left
    blank, the server fills it the same way.
  - The result is **BOOKED** (with the notional), field errors beside each
    field (nothing is sent to the ledger), or **REJECTED by the ledger**
    with the gRPC status and the ledger's message.
- **Blotter:** every booked trade, newest first.
- **Positions:** net quantity per security from `Position.Search`, the last
  recorded price and the market value at it, and a total. A position sold
  back to zero shows as "0 (flat)".
- **Universe:** the tradable securities, their last recorded price and
  date, and the settle convention.

Things to try (prices as recorded):

- buy 1,000,000 of 91282CRU7 at 100.05: booked, settle T+1;
- buy 1,000,000 EUR/USD at 1.12 on Thu 24 Dec 2026: settles Tue 29 Dec
  (T+2 over Christmas);
- buy SPY at 900: refused by the form, 23.6% from the last price 728.080017;
- sell more SPY than you hold: refused by the mock ledger,
  `FAILED_PRECONDITION`, "A sell transaction was created but there are no
  tax lots to reduce…".

## The starter logic

Plain functions in `web/src/lib/blotter/`, with no gRPC and no SvelteKit:

- **`calendar.ts`:** a US settlement calendar: weekends and the Federal
  Reserve holidays, computed by rule (New Year, MLK, Presidents, Memorial,
  Juneteenth, Independence, Labor, Columbus, Veterans, Thanksgiving,
  Christmas; Sunday → Monday, Saturday not moved, as the Fed observes them).
  `addBusinessDays`, `businessDaysBetween`, `isBusinessDay`.
- **`trade.ts`:**
  - `kindOf(productType)`: TREASURY (notes, bonds, bills, TIPS, FRNs),
    EQUITY (ETF, equity) or FX (FX_SPOT).
  - `defaultSettleDate`: Treasuries T+1, equities T+1, FX T+2, in US
    business days.
  - `validateTrade(form, security)`: every failing field gets its own
    message:
    - required: security (and found), side, quantity, price, trade date;
    - quantity and price are numbers (commas allowed) and positive;
    - price within **±10% of the last recorded price** (inclusive);
    - settle date a real date, **not before the trade date**, and a US
      business day; blank means the default.
  - `notional(quantity, price, productType)`: Treasuries are quoted per 100
    face, so quantity × price / 100 (the quantity is the face amount, as in
    ledger-models' MARKET_VALUE definition); ETFs and FX quantity × price
    (FX: euros × USD per euro).
  - `positionRows` / `totalMarketValue`: the position table, joined to the
    universe and valued at the last recorded price.

The mock ledger's own arithmetic is in `mock-services/src/book.ts`:
`netPositions` (exact decimal sums of BUY +, SELL − per portfolio and
security) and `sellShortfall` (ledger-service's pre-write SELL check).

Server side, `web/src/lib/server/`: `requests.ts` (the request builders,
shared with the recorder and the tests), `grpc.ts` (one promise wrapper per
RPC), and `blotter-page.ts` (the load and the book action; the route only
wires them up).

### Starter simplifications

- **One calendar for everything.** Equities really follow DTC/NYSE (Good
  Friday closed; Columbus and Veterans Day open) and an FX spot date needs
  both currencies' calendars. No early closes or one-off closures.
- **The price check uses the last recorded price**, whatever its date:
  Treasuries 25 Nov 2026, ETFs 4 Dec 2026, EUR/USD 9 Oct 2026.
- **The mock ledger books BUY and SELL only**, keeps no tax lots or cost
  basis, adds no cash-impact children, and loses the book when it stops.
- **The ledger checks no signs**: like ledger-service, the mock would book
  a negative quantity. The form is what refuses one.
- **Numbers on the page are JavaScript numbers**; the quantities and prices
  sent to and summed by the mock are exact decimals.

### Extend here

- `trade.ts`: more product kinds and conventions (bills T+0, corporates),
  a fat-finger notional limit, a sell-versus-position pre-check, accrued
  interest in bond notionals.
- `calendar.ts`: per-product calendars and the second currency for FX.
- `book.ts` (mock): FIFO lots and cost basis, cancellations, trade-date vs
  settle-date positions.

## Offline: enforced, not just documented

The same three checks as the other folders:

- **Guard:** `shared/offline-guard.mjs` (the same file as `sigma-moves/`)
  throws on any non-loopback socket, DNS lookup or fetch. It is loaded by
  `npm test` (vitest `setupFiles`), by both processes `npm run dev` starts
  (`NODE_OPTIONS=--import`) and by the mock server.
  `mock-services/test/offline-guard.test.ts` checks it.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn`, then `sudo -n unshare -n` dropping back to the
  calling user.
- **Nothing phones home:** `.npmrc` turns off npm's update notifier, funding
  and audit; the IBM Plex fonts come from `@fontsource/*`; no CDNs or
  analytics; the servers bind to 127.0.0.1.

## Layout

```
data/            recorded ledger-models messages, universe.json (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models
  offline-guard.mjs  blocks non-loopback network use
mock-services/
  src/store.ts     decodes data/ at startup; the in-memory book
  src/book.ts      net positions and the SELL check (pure)
  src/services.ts  the six RPCs as pure functions
  src/server.ts    grpc-js wiring with the package's service definitions
  test/            services in-process and over loopback, book, data/ vs protos, the guard
web/
  src/routes/      +page.svelte, +page.server.ts (load + "book" action), reduced +layout.svelte
  src/lib/blotter/ calendar.ts, trade.ts, format.ts (pure)
  src/lib/server/  requests.ts, grpc.ts, blotter-page.ts
  src/components/  TradeForm, BlotterTable, PositionsTable, UniverseTable
  src/tests/       calendar, trade, load + action over loopback, page (jsdom)
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers (`Position`, `PositionFilter`, `Identifier`, `ZonedDateTime`, `UUID`, the decimal codec, `transaction_rules.validate`, `product_hierarchy.instrumentTypeOf`, `pack`) | **1.1.77**, pinned in `package.json`, the same version as the other folders, loaded only through `shared/ledger.ts`. |
| ledger-service (`/opt/fintekkers/ledger-service`, read at commit 9602c7a, 4 Dec 2026) | The semantics the mock copies: `TransactionAPIGRPCImpl.createOrUpdate` / `validateCreateRequest`, `search`'s default limit, `TaxLotCalculator`'s SELL check, `PortfolioAPIGRPCImpl.search`'s name filter. |
| price-service-rust | `Price/Search` ordering (as_of desc, then `limit`) and default limit. |

No ui-service code is copied (there is no live page). The styling (theme
tokens, white cards, mono table body) is copied from `risk-limits/`.

## Data

Recorded on 7 Dec 2026, 20:22 UTC, from the live services on the FinTekkers
box (ledger-service 127.0.0.1:8082, price-service 127.0.0.1:8083) by
`scripts/record.ts`, which sends the page's own requests
(`web/src/lib/server/requests.ts`) and calls Search RPCs only.

| File | Contents | Size |
| --- | --- | --- |
| `data/universe.json` | the universe (identifier, identifier type, price as-of) and the portfolio name filter: configuration, not recorded | 1.2 KB |
| `data/securities.jsonl` | 7 `SecurityProto`s, one Security.Search (IDENTIFIER EQUALS) each: 4 Treasuries (91282CRU7 4.625% 2028-10-31, 91282CRT0 4.75% 2031-10-31, 91282CRX1 5% 2036-11-15 notes; 912810UY2 5.375% 2056-11-15 bond), SPY and XLK (ETF), EUR/USD (FX_SPOT) | 4.2 KB |
| `data/prices.jsonl` | 7 `PriceProto`s: Price.Search (SECURITY_ID, `limit` 1) as of 25 Nov 2026 for the Treasuries (FedInvest end-of-day prices stop after that), 4 Dec 2026 for the rest. Treasuries 100.03125, 100.5625, 101.4375, 102.375 (25 Nov); SPY 728.080017, XLK 160.809998 (4 Dec); EUR/USD 1.1193 (9 Oct, the series' last close) | 1.9 KB |
| `data/portfolios.jsonl` | the one `PortfolioProto` Portfolio.Search returned for name filter "Test Portfolio": **"Test Portfolio 2"**, a real (test) portfolio in the ledger | 0.2 KB |
| `data/index.json` | when, from where, counts | 0.3 KB |

About 8 KB in total. Each line is `{readable summary…, "proto": "<base64>"}`;
`proto` is the data, and `mock-services/test/data.test.ts` checks the
summaries against it. The Treasury prices match `yield-curve/`'s 25 Nov
recording.

**No transactions are recorded.** The book starts empty: every trade on the
page is made by you, in memory.

## Mocked RPCs

All on one port; every other RPC on these services returns `UNIMPLEMENTED`.
Errors end a stream with `call.emit("error", …)`.

| RPC | What the mock does |
| --- | --- |
| `security_service.Security/Search` | Searches the 7 recorded securities: IDENTIFIER (type and value) and SECURITY_ID filters, EQUALS, ANDed. No filter, another field or operator: `INVALID_ARGUMENT`. |
| `price_service.Price/Search` | SECURITY_ID filter; the recorded price if its as_of is at or before the request's, newest first, then `limit`. Unset limit: the live "Results limited to 1000 records" warning. `date_range`: `INVALID_ARGUMENT`. |
| `portfolio_service.Portfolio/Search` | `name_filter`, case-insensitive substring (as ledger-service). No name filter: `INVALID_ARGUMENT`. |
| `transaction_service.Transaction/CreateOrUpdate` | ledger-service's `validateCreateRequest`, with its messages: type and position status not UNKNOWN, price present and a valid decimal (a link price cannot be resolved), quantity a valid decimal, no REFERENCE_INDEX security, and ledger-models' transaction rules for the two fields the ledger enforces (`price.price_type`, `security.bond_details.face_value`). Failing any: `INVALID_ARGUMENT` "There was an error with the requests. Please call the validate endpoint to see granular errors: …". Then: no portfolio, trade or settlement date → `INVALID_ARGUMENT` "transaction is missing a required field"; a type other than BUY/SELL → `UNIMPLEMENTED`; a SELL for more than the portfolio holds → `FAILED_PRECONDITION` with the ledger's tax-lot message. Otherwise a UUID is given (if none) and the trade is appended; the response echoes the request. |
| `transaction_service.Transaction/Search` | PORTFOLIO_NAME / PORTFOLIO_ID EQUALS, as_of; booking order; `limit`, default 1,000 with the ledger's warning. |
| `position_service.Position/Search` | TRANSACTION positions, DEFAULT_VIEW, measure DIRECTED_QUANTITY, fields SECURITY_ID / IDENTIFIER / PRODUCT_TYPE / PORTFOLIO_NAME / PORTFOLIO_ID (packed as ledger-service packs them, readable with the `Position` wrapper); filters PORTFOLIO_NAME / PORTFOLIO_ID EQUALS and TRADE_DATE LESS_THAN_OR_EQUALS. Net quantity per (portfolio, security), exact, in first-booked order; a position netted to zero stays with 0. Other measures or fields: `INVALID_ARGUMENT`; TAX_LOT or another view: `UNIMPLEMENTED`. |

Every request with an `as_of` must carry a `time_zone`, as the live services
require.

## Verification (7 Dec 2026)

- **`npm test`:** 60 tests in 8 files pass, with the guard loaded:
  - calendar 6, trade (validation, settle defaults, notional, positions) 13;
  - load and book action over loopback 5; page in jsdom 5;
  - mock services 16, book 7, data/ 3; guard 5.
- **`npm run test:offline`:** 60 pass, through the `sudo unshare -n` branch.
- **`npm run check`:** `tsc` clean; svelte-check 0 errors, 0 warnings.
- **Hand checks** in the tests: the Fed's 2026 holiday list typed in from
  its published schedule; T+1 over Thanksgiving (25 Nov → 27 Nov) and T+2
  over Christmas (24 Dec → 29 Dec); the ±10% bounds for SPY (655.272015 to
  800.888019) and the note (to 110.034375); 1,500,000 face × 100.03125 /
  100 = $1,500,468.75; a mixed book's total worked out line by line.
- **`npm run dev` in a loopback-only namespace**
  (`sh scripts/test-offline.sh sh <script>`): the page rendered the universe
  and "No trades booked yet"; a POST to `?/book` (buy 100 SPY at 730, settle
  blank) booked with settle 2026-12-08 and notional $73,000; selling 150
  SPY was refused, `FAILED_PRECONDITION` "… Trying to close quantity of 150
  and 100 available …"; the page then showed the trade and the SPY
  position; curl to www.fintekkers.org failed (no route).
