# risk-limits

A **starter project**: a risk limits monitor with a pre-trade safeguard.

It watches position risk (DV01, modified duration and concentration) against
the limits in `data/limits.json`, and checks a proposed trade before it is
done. A trade that would create a breach, or make an existing breach worse,
is rejected, and the rejection is logged with its reason.

Unlike the other folders, this one is not a copy of a live page. It is a
starting point built on the same pattern: recorded data, a mock gRPC
backend, and a small SvelteKit page. Nothing needs a database or the network
at run or test time. The logic is deliberately small. The places to build on
are marked **"Extend here"** in the code.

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
| Web app | http://127.0.0.1:5182/ (`WEB_PORT` to change) |
| Mock gRPC server (Position, Security, Price, Valuation) | 127.0.0.1:50059 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |
| Alert log file | `outbox/alerts.jsonl` (`OUTBOX_DIR` to change; `OUTBOX_DIR=off` keeps alerts in memory only) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the monitor and the safeguard (pure functions), the alert log, the mock services (in-process and over loopback), the page's load and trade action over a loopback mock, the page rendered in jsdom, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/`. It needs the live services and is the only command allowed to leave loopback. |

## What the page shows

- **Header:** the portfolio, the as-of date, and the book's market value,
  DV01 and market-value-weighted modified duration. A badge counts the
  limits in breach and the limits at warn.
- **Limits:** one row per limit, showing the worst subject, its value
  against the limit, a utilisation bar (with the warn level marked) and a
  status. BREACH rows are red, WARN rows amber.
- **Try a trade:** pick a security from the book, choose buy or sell, and
  enter a face amount. The page answers **ACCEPTED** or **REJECTED**, with
  one reason per limit the trade would breach or push further over, and
  shows the limits as they would be after the trade. Nothing is booked.
- **Positions:** the book, largest DV01 first: face, price, market value,
  modified duration and DV01. A security over the per-security DV01 limit
  is red; one at its warn level is amber.
- **Alert log:** every rejected trade and every limit breach, newest first.

With the recorded data and `data/limits.json`:

| Limit | Value | Limit | Status |
| --- | --- | --- | --- |
| Portfolio DV01 | $689.0M | $800M | WARN (86.1%) |
| DV01 per security | 912810QU5 $28.98M (also 912810QE1 $28.71M) | $28.5M | BREACH (101.7%) |
| Concentration by product type | Treasury bonds 46.9% | 60% | OK (78.2%) |
| Modified duration (market-value weighted) | 6.52 years | 8.5 years | OK (76.7%) |

Some trades to try:

- buy 100M of 912810QU5: rejected, because it worsens the per-security
  breach;
- sell 1B of 912810QU5: accepted, because it reduces the breach;
- buy 1B of 912828YS3: accepted, because it stays within every limit;
- buy 150B of 912810SY5: rejected, because it creates a breach of
  portfolio DV01 and of DV01 per security.

## The starter logic

Plain functions in `web/src/lib/risk/`, with no gRPC and no SvelteKit, each
tested on its own:

- **`book.ts`:** `BookRow` (one position and its risk), `Trade`,
  `parseTrade` (form input to a trade, or an error) and `applyTrade` (the
  book as if the trade were done).
- **`limits.ts`:** the monitor.
  - Each limit is checked per **subject**: the whole portfolio (total DV01,
    modified duration), each security (DV01 per security) or each group
    (concentration).
  - `statusOf(value, max, warnAt)` is **BREACH** when the value is above
    `max`, **WARN** from `warnAt × max`, and **OK** below that.
  - `monitor(rows, config)` gives each limit's status (that of its worst
    subject) and its checks, worst first.
  - Unvalued rows are left out.
- **`safeguard.ts`:** `checkTrade(rows, config, trade)` runs the monitor on
  the book and on the book after the trade.
  - It **rejects** the trade if, for any limit and subject, the subject
    goes from OK or WARN to BREACH (*creates a breach*), or stays in
    BREACH and its value grows (*worsens a breach*).
  - It allows a trade that reduces a breached exposure, even if the
    exposure is still over the limit.
  - It returns the reasons, and the limits before and after the trade.

Server side, in `web/src/lib/server/`:

- **`book.ts`:** loads the book. It builds the requests, runs the four
  RPCs, applies the selection and turns the results into rows (see Data).
- **`data.ts`:** reads `data/limits.json` (validated, on every request, so an
  edit shows on reload) and the as-of date.
- **`alerts.ts`:** the alert log.
  - It is kept in memory (the newest 200) and appended to
    `outbox/alerts.jsonl`, one JSON object per line. This follows the way
    `request/` writes its mails to an outbox.
  - Each subject in breach is logged once (`LIMIT_BREACHED`). If it
    recovers and then breaches again, it is logged again.
  - Each reason for a rejected trade is logged (`TRADE_REJECTED`), with
    the trade.
- **`risk-page.ts`:** the load and the trade action. The book is loaded once
  per as-of date and cached. `routes/+page.server.ts` only wires these up.
- **`grpc.ts`:** one promise wrapper per RPC. Each reads `MOCK_GRPC_ADDR` on
  every call.

### Starter simplifications

- **"Try a trade" does not call the valuation service.** It scales the
  position's recorded DV01 and market value linearly by the new face
  (per-unit DV01 × new quantity), and leaves modified duration unchanged.
  This is exact at an unchanged price, but it is not a new valuation, and
  the mock could not answer one anyway: it only replays recorded requests.
  Only securities already in the book can be traded. A sale past zero goes
  short, and the limits use absolute DV01 and gross market value.
- **Numbers are JavaScript numbers**, parsed from the services' exact decimal
  strings. The strings are kept in `BookRow.raw` and shown as cell tooltips.
- **The book is the 40 largest positions**, not the whole portfolio (see
  Data).
- **Accepted trades are not booked.** The project is read-only against the
  ledger.

### Extend here

- Re-value a proposed trade through `Valuation.RunValuation`, instead of
  scaling the recorded valuation linearly (`applyTrade`).
- Add new limit kinds (`limits.ts`), such as key-rate DV01, convexity or
  maturity buckets.
- Add soft limits that need an override with a reason, per-trader limits,
  or a cap on trade size (`safeguard.ts`).
- Send alerts where people will see them: mail, chat or a ticket
  (`alerts.ts`).
- Value TIPS (CPI-U through Price.Search) and FRNs (fixings), so they can
  join the book (`server/book.ts`, `VALUED_PRODUCT_TYPES`).

### Limits file

`data/limits.json`:

```json
{ "warnAt": 0.8,
  "limits": [
    { "id": "portfolio-dv01", "label": "Portfolio DV01", "kind": "TOTAL_DV01", "max": 800000000 },
    { "id": "security-dv01", "label": "DV01 per security", "kind": "SECURITY_DV01", "max": 28500000 },
    { "id": "product-type-concentration", "label": "Concentration by product type", "kind": "CONCENTRATION", "by": "productType", "max": 60 },
    { "id": "modified-duration", "label": "Modified duration (MV-weighted)", "kind": "MODIFIED_DURATION", "max": 8.5 } ] }
```

- `max` is the breach level, in the limit's own unit:
  - dollars for `TOTAL_DV01` and `SECURITY_DV01`;
  - percent of gross market value for `CONCENTRATION`;
  - years for `MODIFIED_DURATION`.
- A limit may set its own `warnAt`.
- `CONCENTRATION` can group `by` `productType` or `issuer`.
  - Issuer concentration is supported and tested.
  - It is not in the file, because the SOMA book has one issuer (US
    Government), so it would always be at 100%.
- **The levels are illustrative.** They were set against the recorded book
  so that one limit breaches and one warns.
- `RISK_LIMITS=<file>` points the server at a different limits file.

## Offline: enforced, not just documented

The rule: at run and test time nothing may resolve or connect to any
non-loopback address. The mock gRPC server and the web app talk over
127.0.0.1, which is allowed. This project uses the same three checks as the
other folders:

- **Guard:** `shared/offline-guard.mjs` (the same file as `sigma-moves/` and
  `soma/`) patches `net.Socket#connect`, `dns.lookup`, `dns.promises.lookup`,
  every `dns.resolve*`, and `fetch`.
  - Anything other than 127.0.0.0/8, ::1 or localhost throws an
    `OfflineViolation`.
  - It is loaded by `npm test` (vitest `setupFiles`), in both processes
    `npm run dev` / `start` spawn (`NODE_OPTIONS=--import`), and by the mock
    server itself.
  - `mock-services/test/offline-guard.test.ts` checks that it blocks
    sockets, DNS and fetch, and lets loopback through.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn`. If that fails, it tries `sudo -n unshare -n`,
  dropping back to the calling user (the FinTekkers box blocks unprivileged
  user namespaces). Otherwise it exits 2.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The IBM Plex fonts come from `node_modules` (`@fontsource/*`).
  - There are no CDNs, Google Fonts or analytics.
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data), and limits.json
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (classes, services, wrappers)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: the four RPCs as replays over data/, in memory
  src/keys.ts      request keys (SHA-256 of the request bytes) and the readable summaries
  src/store.ts     decodes data/ at startup
  src/services.ts  Position.Search, Security.Search, Price.Search, Valuation.RunValuation as pure functions
  src/server.ts    grpc-js wiring with the package's service definitions
  test/            services in-process and over loopback, data/ vs protos, the guard
web/             SvelteKit app
  src/routes/      +page.svelte, +page.server.ts (load + "trade" action), reduced +layout.svelte
  src/lib/risk/    book.ts, limits.ts, safeguard.ts, format.ts (pure)
  src/lib/server/  book.ts (the load), risk-page.ts, alerts.ts, data.ts, grpc.ts
  src/components/risk/  LimitsTable, PositionsTable, TradeForm, AlertLog
  src/tests/       limits, safeguard, alerts, load + action over loopback, page (jsdom)
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
outbox/          alerts.jsonl (git-ignored; created on the first alert)
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers (`Position`, `PositionFilter`, `QueryPositionRequest`, `forSecurity`, `checkProductInput`, decimal codec) | **1.1.77**, pinned in `package.json`, the same version as the other folders. mock-services, web, tests and the recorder all load it through `shared/ledger.ts`. |

There are no `.proto` files here. No ui-service code is copied, because
there is no live page. The styling (theme tokens, white cards, mono table
body) follows `soma/`.

## Data

Recorded on 7 Dec 2026, 19:44 UTC, from the live services on the FinTekkers
box: ledger-service 127.0.0.1:8082, price-service 127.0.0.1:8083 and
valuation-service 127.0.0.1:8080. The data is **as of 2 Dec 2026**, the
latest H.4.1 week, the same week `soma/` uses.

**Portfolio:** "Federal Reserve SOMA Holdings", the bond portfolio `soma/`
uses.

**Selection (the book):** `web/src/lib/server/book.ts`, `selectPositions`.

1. Position.Search returns all 436 open positions.
2. The book keeps only TREASURY_NOTE, TREASURY_BOND and TBILL positions
   maturing after the as-of date. These are ledger-models' bond input
   type, which the valuation service prices from a clean price alone. TIPS
   (which need CPI-U readings) and FRNs (fixings) are left out, and so is
   the cash row.
3. It takes the **40 largest by face** (`TOP_N`): 21 bonds, 15 notes and 4
   bills.

That book is $1.057T of market value, $689.0M of DV01 and 6.52 years of
modified duration.

| File | Contents | Size |
| --- | --- | --- |
| `data/positions.jsonl` | 436 `PositionProto`s: the one Position.Search (SECURITY_ID × IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE × SECURITY_ISSUER_NAME, DIRECTED_QUANTITY), in stream order | 0.33 MB |
| `data/securities.jsonl` | 40 Security.Search calls (SECURITY_ID EQUALS): request, key, the `QuerySecurityResponseProto`s | 37 KB |
| `data/prices.jsonl` | 40 Price.Search calls (SECURITY_ID EQUALS, `limit` 1, as of 2 Dec 23:59:59Z): request, key, the `QueryPriceResponseProto` (every price dated 2 Dec 2026) | 23 KB |
| `data/valuation.jsonl` | 40 Valuation.RunValuation calls (DV01, MODIFIED_DURATION, MARKET_VALUE; bond input at the recorded clean price; `position_input` DIRECTED_QUANTITY = the position's face): request, key, the `ValuationResponseProto` | 68 KB |
| `data/index.json` | when and where; the as-of date and the selection; the Position.Search request (base64 and readable), response stamp and chunk sizes; call counts | 2 KB |
| `data/limits.json` | the limits (configuration, not recorded) | 1 KB |

That is 0.47 MB in total. Each line is one recording, for example:

```json
{"key":"de145b…","measures":["DV01","MODIFIED_DURATION","MARKET_VALUE"],"input":1,"ids":"912828YS3","asOf":"2026-12-02T23:59:59.000Z","cleanPrice":"91.53125","directedQuantity":"54497640800","measureResults":{"DV01":"14062690.0043…","MODIFIED_DURATION":"2.8166…","MARKET_VALUE":"49927159270.55"},"response":"CIUB…","request":"CH4S…"}
```

- `proto` / `response` / `responses` is the data: base64 of the message
  bytes exactly as the live service returned them.
- `key` is the SHA-256 of the request bytes. The mock finds recordings by
  key.
- The other fields are a readable summary. A test checks they agree with
  the messages, and that each key matches its request.
- DV01 is in dollars for the position's face, and positive for a long
  position. It agrees with market value × modified duration × 0.0001.
- Price.Search answers `truncated` with `limit` 1, because older prices
  matched too. That is expected, since the page asks for the latest price
  only. No response carried a warning or an error.

### Recording

```sh
npm run record     # AS_OF, LEDGER_ADDR, PRICE_ADDR, VALUATION_ADDR to override
```

`scripts/record.ts` runs the page's own `loadBook` against the live
services through a recording proxy on loopback, so every recorded request
is exactly one the page sends.

- It is read only: it calls Search and RunValuation, nothing else.
- Any error, any warning, or a position the load could not value stops it
  before it writes, so `data/` never holds a partial book.
- `AS_OF` defaults to the latest Wednesday on or before today.

## Mocked RPCs

All four are **replays**. The mock does not aggregate, search or price
anything. It answers each recorded request (matched on its exact bytes) with
the live answer, and rejects anything else, naming what was asked. Every
other RPC on these services returns `UNIMPLEMENTED`.

- **`fintekkers.services.position_service.Position/Search`**
  (ledger-service).
  - It returns the one recorded search, in the recorded chunks (at most
    1,000 positions per response). Each response echoes the request, and
    the response stamp's warnings come on the first response only.
  - Any other search (date, portfolio, fields, measures) is
    `INVALID_ARGUMENT`.
- **`fintekkers.services.security_service.Security/Search`**
  (ledger-service) and **`fintekkers.services.price_service.Price/Search`**
  (price-service).
  - Each returns the recorded responses for the 40 book securities.
  - Any other request is `INVALID_ARGUMENT`, naming the security.
- **`fintekkers.services.valuation_service.Valuation/RunValuation`**
  (valuation-service).
  - It returns the recorded response, or the recorded live error.
  - Any other request is `UNIMPLEMENTED` "input not in the mock recording"
    (as in `tips/` and `corporate-bond/`). This includes another quantity
    or price, which is why "try a trade" scales the recorded valuation
    instead of calling the service.

The server ends a failed stream with `call.emit("error", …)`.

## Verification (7 Dec 2026)

- **`npm test`:** 75 tests in 7 files pass, with the guard loaded:
  - limits 22, safeguard 16, alerts 3;
  - load and trade action over loopback 10;
  - page in jsdom 7;
  - mock services 12;
  - guard 5.
- **`npm run test:offline`:** 75 pass, through the `sudo unshare -n`
  branch (`unshare -rn` is blocked by AppArmor on this box).
- **`npm run check`:** 0 errors, 0 warnings. `tsc -p tsconfig.json`
  (mock-services, scripts, shared) is also clean.
- **`npm run dev` in a loopback-only namespace**
  (`sh scripts/test-offline.sh …`):
  - the page rendered: limits WARN, BREACH, OK, OK;
  - a POST to `?/trade` (buy 100M of 912810QU5) returned REJECTED,
    "Worsens a breach of DV01 per security (912810QU5): 29,065,346.9 vs
    max 28,500,000 (102.0%)";
  - `alerts.jsonl` got the two breaches and the rejection;
  - curl to www.fintekkers.org failed (no route).
