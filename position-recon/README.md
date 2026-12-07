# position-recon

A standalone, offline **starter project**: reconcile two position queries,
one per portfolio, and show the differences. One portfolio is the trader
book, the other the custodian's view. It has recorded ledger data, a mock
gRPC backend and a small SvelteKit page, with no database and no network
access at run or test time.

Unlike the other folders, this is **not a copy of a live page**. It is a
starting point: the matching, the comparisons and the page are small plain
functions, each marked "Extend here", with tests.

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
| Web app (the recon page) | http://127.0.0.1:5183/ (`WEB_PORT` to change) |
| Mock gRPC server (Position) | 127.0.0.1:50060 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

Pick the trader portfolio, the custodian portfolio and an as-of date, then
**Reconcile**. The form is a plain GET, so each selection is a URL
(`/?trader=…&custodian=…&asOf=2026-11-27`). Two dates are recorded:
2026-12-04 (the default) and 2026-11-27.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the key, the reconciliation, the table's filter and sort, the seeded breaks on the recorded data, the server load and the page (jsdom), the mock service (in-process), one end-to-end load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live ledger and is the only command allowed to leave loopback. |

## Offline: enforced, not just documented

The same three layers as the other projects:

- **Guard:** `shared/offline-guard.mjs` (the same file as `soma/` and
  `sigma-moves/`) throws on any socket, DNS lookup or `fetch` that is not
  127.0.0.0/8, ::1 or localhost. It is loaded by `npm test` (vitest
  `setupFiles`), in both processes `npm run dev` / `start` spawn
  (`NODE_OPTIONS=--import`), and by the mock server itself.
  `mock-services/test/offline-guard.test.ts` checks it.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn`, then `sudo -n unshare -n` dropping back to the
  calling user, and otherwise exits 2. Pass a command to run something else
  offline, e.g. `sh scripts/test-offline.sh npm run dev`.
- **Nothing phones home:** `.npmrc` turns off npm's update notifier, funding
  and audit calls; the IBM Plex fonts come from `node_modules`
  (`@fontsource/*`); no CDNs, Google Fonts or analytics; both servers bind
  to 127.0.0.1.

## Layout

```
data/
  recon-config.json   the two portfolios, recorded dates, maturity window, tolerances
  positions/          recorded PositionProtos, JSON Lines (see Data)
  index.json          the recorded searches: requests, response stamps, row counts
  expected-breaks.json  what the recon must find per date (a test checks it)
shared/
  ledger.ts           the one loader for @fintekkers/ledger-models
  offline-guard.mjs   blocks non-loopback network use
mock-services/        gRPC server: Position.Search over data/, in memory
  src/store.ts        decodes data/ at startup; the readable-summary function
  src/services.ts     Position.Search as a pure function (request in, responses out)
  src/server.ts       grpc-js wiring with the package's service definition
  test/               semantics tests (in-process), the load over loopback, the guard
web/                  SvelteKit app
  src/routes/         +page.svelte, +page.server.ts, reduced +layout.svelte
  src/lib/recon/      key.ts, reconcile.ts, view.ts, config.ts: the starter logic
  src/lib/server/     recon-load.ts: the request builder, rowOf, the two searches
  src/lib/positions.ts  searchPositions (the gRPC client)
  src/components/     ReconSummary.svelte (tiles), ReconTable.svelte (break table)
  src/tests/          recon-* tests
scripts/
  dev.mjs             starts mock-services and web together, guard loaded
  test-offline.sh     npm test in a loopback-only network namespace
  record.ts           the recorder that wrote data/
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definition, wrappers | **1.1.77**, pinned in `package.json` (as in `soma/` and `sigma-moves/`); mock-services, web, tests and the recorder all load it through `shared/ledger.ts` |
| Layout, guard, `dev.mjs`, `test-offline.sh`, the gRPC client, the mock's search semantics, theme tokens and layout shell | `soma/` in this repo |

There are no `.proto` files here.

### What the page calls

`+page.server.ts` → `loadRecon` (`$lib/server/recon-load.ts`) → two
`searchPositions` calls, in parallel, both
**`fintekkers.services.position_service.Position/Search`**. Each is
`reconRequest(portfolio, asOf, maturityOnOrBefore)`:

| | Trader book | Custodian |
| --- | --- | --- |
| PORTFOLIO_NAME EQUALS | `Federal Reserve SOMA Holdings` | `SOMA Custodian Statement` |
| Date cut, LESS_THAN_OR_EQUALS the as-of | TRADE_DATE | SETTLEMENT_DATE |
| MATURITY_DATE LESS_THAN_OR_EQUALS | 2027-04-30 | 2027-04-30 |
| Fields | IDENTIFIER, SECURITY_ID, PRODUCT_TYPE, MATURITY_DATE | same |
| Measures | DIRECTED_QUANTITY, MARKET_VALUE | same |
| as_of | the as-of 23:59:59Z, TRANSACTION positions, DEFAULT_VIEW | same |

The portfolio names, each one's date cut, the dates and the window come
from `data/recon-config.json`.

## The starter logic

All in `web/src/lib/recon/`, plain functions, no I/O.

- **Matching key** (`key.ts`). Positions are keyed by security identifier:
  the **CUSIP**; else an **ISIN**, where a US ISIN (`US` + CUSIP + check
  digit) is turned into its CUSIP; else the ledger's **security uuid**
  (SECURITY_ID). A custodian often uses a different identifier from the
  trading system (ISIN, SEDOL, its own number). The seeded data has one
  security the custodian reports by ISIN, which still matches. *Extend
  here*: add a mapping in `keyOf`, e.g. a SEDOL → CUSIP table or a
  Security.Search lookup.
- **Comparison** (`reconcile.ts`). Differences are always custodian −
  trader. Quantity is DIRECTED_QUANTITY. Price is the **implied price**,
  market value ÷ quantity × 100, because positions carry no price field.
  Tolerances are in `data/recon-config.json`: quantity `0` (exact), price
  `0.01` per 100 of face, market value `0.5` bp of the trader's MV. A value
  exactly at the tolerance is within it. All arithmetic is decimal.js on
  exact decimal strings.
- **Categories**, checked in this order:

  | Category | When |
  | --- | --- |
  | `MISSING_AT_CUSTODIAN` | in the trader book only |
  | `MISSING_AT_TRADER` | at the custodian only |
  | `QUANTITY_BREAK` | \|quantity diff\| > tolerance |
  | `PRICE_BREAK` | quantities agree, but \|price diff\| > 0.01, or \|MV diff\| > 0.5 bp, or only one side has a market value |
  | `MATCHED` | everything within tolerance; flagged "Within tolerance" (`hasDiff`) when a difference exists |

  Positions with no market value on either side (FRNs, for which the
  ledger has no fixing) are compared on quantity alone. Two positions with
  the same key on one side are summed. *Extend here*: one more check in
  `classify()`, and one more entry in `CATEGORIES` if it needs a category.
- **Summary**: a count per category, how many matched rows carry a
  within-tolerance difference, and the total absolute MV difference (a
  missing side counts as 0).
- **Page**: the two portfolio pickers and the as-of, summary tiles, and a
  break table (security, trader qty, custodian qty, diff, trader MV,
  custodian MV, diff, category and why) with a category filter and a sort
  (MV difference, quantity difference, category, security; either
  direction). Matched rows are collapsed by default ("Show 58 matched").
  The table's filter, sort and number formats are in `view.ts`.

## Data

Recorded on 7 Dec 2026, 19:42 UTC, from ledger-service on the FinTekkers
box (127.0.0.1:8082), read-only (Position.Search only). The ledger has
about 25 portfolios, but only **Federal Reserve SOMA Holdings** holds a
real book (the others are test portfolios with a cash line or a few rows).
Its 435 Treasuries are cut to those **maturing on or before 30 Apr 2027**
(bills, notes, FRNs), to keep each side at 60-70 positions.

| File | Contents | Size |
| --- | --- | --- |
| `data/positions/trader-2026-12-04.jsonl` | 61 `PositionProto`s: the trader book, as ledger-service returned it | 40.8 KB |
| `data/positions/custodian-2026-12-04.jsonl` | 62: the custodian view (derived, below) | 41.5 KB |
| `data/positions/trader-2026-11-27.jsonl` | 65 | 43.5 KB |
| `data/positions/custodian-2026-11-27.jsonl` | 66 | 44.2 KB |
| `data/index.json` | when and where; per search: the app's request (base64 and readable), the custodian's live request, the response stamp with its first-response warnings, chunk sizes, row counts; the seed sizes | 79.7 KB |
| `data/expected-breaks.json` | per date, every break the recon must report, and why | 3.3 KB |
| `data/recon-config.json` | portfolios, dates, window, tolerances | 0.5 KB |

That is 254 KB in total. Each line is one message, for example:

```json
{"maturityDate":"2027-03-18","identifier":"CUSIP 912797UD7","securityId":"c24bb834-ff51-417a-afde-04d8565b6156","productType":"TBILL","marketValue":"13196873711.53","directedQuantity":"13360916100","proto":"CAkSAhgBUAFY…"}
```

`proto` is the data: base64 of the `PositionProto` bytes. The mock decodes
it with `PositionProto.deserializeBinary`. The other fields are a readable
summary, and a test checks they agree with `proto`. Every response carries
ledger-service's warnings on its first message: "MARKET_VALUE for … uses
the 2026-12-03 price", and for the two FRNs "MARKET_VALUE unavailable …
missing market data FRN_FIXINGS". They are kept in the response stamp and
sent back the same way. The FRNs therefore have no market value on either
side.

### How the two views were made

- **Trader book**: the ledger's real answer for the SOMA portfolio cut on
  **trade date**, saved unchanged.
- **Custodian view**: the ledger's real answer for the **same portfolio
  cut on settlement date** (custodians report settled positions), then a
  small fixed set of seeded breaks (`scripts/record.ts`, `deriveCustodian`),
  saved under the portfolio name `SOMA Custodian Statement`. This
  portfolio does not exist in the ledger; the name is what the app asks the
  mock for. `index.json` keeps both the app's request and the live one.

Seeds go on securities where the two cuts agree exactly, picked in
maturity order: the 1st, 2nd and 3rd bill and the 1st and 2nd note. So the
CUSIPs differ between dates.

### The breaks the page must find

The recon reports exactly these, and nothing else
(`web/src/tests/recon-recorded.test.ts` checks it against
`data/expected-breaks.json`). Every other security matches exactly.

**As of 2026-12-04** (61 trader, 62 custodian positions):

| Security | Category | What |
| --- | --- | --- |
| 912797WE3 (bill, 8 Dec 2026) | MISSING_AT_CUSTODIAN | Seeded: removed from the custodian view (27,728,880,500 face). |
| 912797WX1 (bill, 6 May 2027) | MISSING_AT_TRADER | Seeded "extra position": a real SOMA holding just outside the trader book's window, added to the custodian view (5,103,836,600 face). |
| 912797VA2 (bill, 3 Dec 2026) | MISSING_AT_TRADER | **Real timing difference**: in the settlement-date cut (17,122,312,800) but not the trade-date cut, so the transaction that took it out has a trade date on or before 4 Dec and a settlement date after it. |
| 912828YX2 (note, 31 Dec 2026) | QUANTITY_BREAK | Seeded: custodian holds 25,000,000 less face (MV scaled to match). |
| 912797VG9 (bill, 10 Dec 2026) | PRICE_BREAK | Seeded: custodian MV 10 bp higher (+20,458,524.27; implied price about +0.10). |
| 91282CDQ1 (note, 31 Dec 2026) | MATCHED, within tolerance | Seeded: custodian MV 0.2 bp higher (+155,367.47), inside the 0.5 bp tolerance. |
| 912797WF0 (bill) | MATCHED | Seeded: the custodian reports it by ISIN US912797WF00; the key maps it back to the CUSIP. |

Summary: 1 missing at custodian, 2 missing at trader, 1 quantity break,
1 price break, 58 matched (1 within tolerance), total |MV difference|
$49,895.0M.

**As of 2026-11-27** (65 trader, 66 custodian positions), the same seeds:

| Security | Category | What |
| --- | --- | --- |
| 912797VZ7 | MISSING_AT_CUSTODIAN | Seeded: removed. |
| 912797WX1 | MISSING_AT_TRADER | Seeded extra position (as above). |
| 912797SU2 (bill, 27 Nov 2026) | MISSING_AT_TRADER | **Real timing difference**: in the settlement-date cut (24,436,749,400) but not the trade-date cut. |
| 912828YU8 | QUANTITY_BREAK | Seeded: 25,000,000 less face. |
| 912797VA2 | PRICE_BREAK | Seeded: MV 10 bp higher. |
| 91282CDK4 | MATCHED, within tolerance | Seeded: MV 0.2 bp higher. |
| 912797WE3 | MATCHED | Seeded: reported by ISIN US912797WE35. |

There is no separate "timing" category. A timing difference shows up as
whichever category it causes (here MISSING_AT_TRADER), and
`expected-breaks.json` labels it.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 npm run record
```

`scripts/record.ts` builds its requests with the app's own `reconRequest`,
sends them straight to ledger-service with no broker or key, and saves the
answers. Per date it makes three searches: the trader book, the
settlement-date cut, and the settlement-date cut with a window one month
wider (only to pick the extra position; not saved). Any error, or any
warning other than the MARKET_VALUE price-date and FRN-fixing ones, stops
it, and it checks that each response echoes its request. If the two cuts
ever differed in market value alone, it would also stop, to be looked at
by hand.

## Mocked RPCs

- **`fintekkers.services.position_service.Position/Search`** (ledger-service
  `PositionAPIGRPCImpl.search`), only. Every other Position RPC returns
  `UNIMPLEMENTED`.
  - It answers exactly the four recorded searches (two portfolios × two
    dates) and does not aggregate. The **portfolio name in the request
    picks the view**. A request is matched on position type, view, the
    field and measure sets (any order), portfolio name, the date-cut field
    and date, the maturity window and the as_of instant.
  - As on ledger-service (and `soma/`'s mock): no measures means
    DIRECTED_QUANTITY; UNKNOWN type and view mean TRANSACTION and
    DEFAULT_VIEW; responses of at most 1,000 positions, each echoing the
    request; warnings on the first response only.
  - `INVALID_ARGUMENT` for: any filter other than PORTFOLIO_NAME EQUALS,
    TRADE_DATE or SETTLEMENT_DATE LESS_THAN_OR_EQUALS and MATURITY_DATE
    LESS_THAN_OR_EQUALS, once each (never ignored); a missing as_of or one
    with no `time_zone`; and any search not recorded (another portfolio,
    date, cut, window, grouping or measure), naming what was asked and what
    is held. Errors go out with `call.emit("error", …)`.

## Verification (7 Dec 2026)

- **`npm test`:** 61 tests pass in 7 files, with the guard loaded: 13
  reconcile, 5 key, 6 view, 6 recorded-data, 7 load and page, 19 mock
  service and end-to-end, 5 guard.
- **`npm run test:offline`:** 61 pass, through the `sudo unshare -n`
  branch (`unshare -rn` is blocked by AppArmor on this box).
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed. Headless Chromium loaded the page (100 requests, **0
  non-loopback, 0 failed, 0 console errors**). It showed the 5 breaks,
  then 63 rows after "Show 58 matched". After switching to 2026-11-27 and
  pressing Reconcile, it showed 67 rows.

## Limitations

- **Two dates, one window.** Only the recorded searches are answered; any
  other date shows "Unavailable for …". Picking the same portfolio for both
  sides works (everything matches).
- **The custodian is derived.** It is the ledger's real settlement-date
  answer plus seeded breaks, not a real custodian file. A real feed would
  come in as another portfolio, or as a file parsed into `PositionRow`s.
- **No price field.** The price compared is implied from MV and quantity;
  there is no separate price or accrued-interest check.
- The dev server is SvelteKit 2 / Svelte 4 with no adapter, as in the other
  projects.
