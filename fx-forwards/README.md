# fx-forwards

A standalone, offline **starter project** for FX: spot and forward points,
cross rates, and settlement dates on holiday calendars, with a small page.
Unlike the other folders it is not a copy of a live fintekkers.org page.
It is a starting point that follows the same layout and rules: recorded
data, a mock gRPC backend, and a SvelteKit page, with no database and no
network access at run or test time.

The logic is deliberately small: plain functions in `web/src/lib/fx/`,
each with an **"Extend here"** note saying what a real implementation would
add.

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
| Web app (the page) | http://127.0.0.1:5180/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50058 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

On the page you pick the base and quote currency (any two of USD, EUR,
GBP, JPY, CHF, CAD and AUD; crosses are allowed), the trade date and the
tenor. The trade date defaults to the latest recorded close, 9 Oct 2026.
The page shows:

- the spot rate and how it was built (e.g. `EUR/USD × USD/JPY`);
- the spot value date;
- a tenor table: ON, TN, 1W, 1M, 2M, 3M, 6M, 1Y, each with value date,
  days from spot, both deposit rates, forward points and outright;
- the calendars that applied and the holidays that were skipped.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (cross rates, value dates, holiday lists, CIP points), the mock services (in-process), reads over loopback gRPC (the services and the page's server load), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/fx/`)

| File | What it does |
| --- | --- |
| `cross.ts` | `crossRate(base, quote, usdPairs)`: BASE/QUOTE = (USD per BASE) ÷ (USD per QUOTE). This gives EUR/JPY = EUR/USD × USD/JPY, EUR/GBP = EUR/USD ÷ GBP/USD and USD/EUR = 1 ÷ EUR/USD. It returns the legs used and the formula. |
| `calendar.ts` | Business days, `spotDate`, `forwardDate` (modified following, end-of-month rule), `tenorDates`. See the rules below. |
| `forwards.ts` | `forwardOutright` and `forwardPoints` by covered interest parity; `depositRate` (USD from SOFR, others from the illustrative table); `closeOn`. |
| `currencies.ts` | Conventions: day-count basis (ACT/365 for GBP, AUD and CAD, ACT/360 for the rest), pip factor (100 for a JPY quote, else 10,000), spot lag (T+1 for USD/CAD), market quoting order. |
| `quote.ts` | `buildQuote`: the page's view model. It combines the functions above for one pair and trade date. |
| `format.ts`, `types.ts` | Display helpers and shared types. |

**Value-date rules:**

- **Spot.** Spot is T+2 business days, or T+1 for USD/CAD.
  - Each day before the last only has to be a business day for the pair's
    non-USD currencies, so a USD holiday on T+1 doesn't stop the count.
  - The value date itself must be a business day for both currencies and
    must not be a USD holiday, even for a cross. This is the USD-holiday
    rule.
  - Example: EUR/USD traded on Thu 8 Oct 2026 would settle on Mon 12 Oct,
    which is Columbus Day, so spot rolls to Tue 13 Oct. USD/JPY traded on
    Fri 9 Oct settles on Wed 14 Oct, because Tokyo is closed for Sports Day
    on Mon 12 Oct.
- **Forwards.**
  - Forward dates are counted from spot: 1W adds 7 days, nM and nY add
    months, clamped to the month's length.
  - End-of-month rule: if spot is the last good day of its month, the
    forward is the last good day of the target month.
  - Dates are then adjusted by modified following on the pair's calendars
    plus USD.
- **ON and TN.** ON is value today (T) and TN is value tomorrow (the next
  good day). Both fall before spot, so their days are negative. If
  tomorrow is already spot, there is no TN, as for USD/CAD or EUR/USD on
  Fri 9 Oct 2026.

**Forward points:**

    F = S × (1 + r_quote · d / basis_quote) / (1 + r_base · d / basis_base)
    points = (F − S) × pip factor

## Offline: enforced, not just documented

The setup is the same as in `sigma-moves/`.

- **Guard:** `shared/offline-guard.mjs` (copied unchanged) patches
  `net.Socket#connect`, `dns.lookup`, `dns.promises.lookup`, every
  `dns.resolve*` and `fetch`. Anything other than 127.0.0.0/8, ::1 or
  localhost throws `OfflineViolation`. It is loaded:
  - by vitest (`setupFiles`);
  - in both processes `npm run dev` starts (`NODE_OPTIONS=--import`);
  - by the mock server itself.

  `mock-services/test/offline-guard.test.ts` checks that the guard works.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  runs the suite in a loopback-only namespace. It tries `unshare -rn`
  first. On the FinTekkers box, unprivileged user namespaces are blocked
  by AppArmor, so it falls back to `sudo -n unshare -n` and then drops back
  to the calling user.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The IBM Plex fonts come from `@fontsource/*` in `node_modules`.
  - There are no CDNs, analytics or Google Fonts, and no Plotly (the page
    has no chart).
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages + static reference JSON (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (copied from sigma-moves)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (copied from sigma-moves)
  src/server.ts    grpc-js wiring (copied; default port 50058)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/fx/      the starter logic (pure functions, see above)
  src/lib/server/  closes.ts (gRPC reads, from sigma-moves), fx.ts (the server load)
  src/tests/       cross, calendar, holidays, forwards, page-load tests
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/ (also rebuilds data/holidays/)
  holidays.ts      the holiday rules that generate data/holidays/*.json
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json` (the same version as the other projects); mock-services, web and the recorder all load it through `shared/ledger.ts` |
| `sigma-moves/` (this repo): layout, `shared/`, `mock-services/`, `closes.ts`, scripts, layout and styling | as of `ed101f5` |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

Changes from the `sigma-moves` copies:

- **`closes.ts`:**
  - the security search takes an identifier type (`EXCH_TICKER` for
    "EUR/USD" etc., `SERIES_ID` for "SOFR");
  - `fetchClosesByTicker` became `fetchClosesByIdentifier`;
  - the default address is 50058.
- **`server.ts`, `dev.mjs`, `vite.config.ts`:** the ports are 50058 and 5180.
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`:** unchanged apart from header comments.

## Data

The data was recorded on 7 Dec 2026, 19:39 UTC, through `scripts/record.ts`
over gRPC: ledger-service on 127.0.0.1:8082 and price-service on
127.0.0.1:8083, with no broker and no key.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the six `FX_SPOT` (product type 41) `SecurityProto`s, found by `EXCH_TICKER` (EUR/USD, GBP/USD, USD/JPY, USD/CHF, USD/CAD, AUD/USD), and the SOFR `SOFR_SERIES` (35) security, found by `SERIES_ID` "SOFR" | 4.6 KB |
| `data/prices/<PAIR>.jsonl` (6 files) | 249 `PriceProto` daily closes per pair, 2025-10-14 → 2026-10-09, oldest first | 46.8 KB each, 281 KB in total |
| `data/prices/SOFR.jsonl` | 293 SOFR fixings (percent), 2025-10-01 → 2026-12-04 | 65 KB |
| `data/index.json` | when and where it was recorded; per series: uuid, row count, first/last value | 2.7 KB |
| `data/holidays/<CCY>.json` (7 files) | weekday holidays for 2025–2027, generated from rules (see below) | 17 KB in total |
| `data/deposit-rates.json` | **illustrative** deposit rates per currency and tenor (see below) | 1 KB |

That is about 410 KB in total.

- **The live FX loader stopped on 9 Oct 2026.** The FX closes end there,
  although SOFR runs to 4 Dec 2026. The page's default trade date is
  therefore 9 Oct 2026. A later date uses the last close and the page says
  so.
- **Message lines.** Each line is one message:
  `{"asOf":"2026-10-09T00:00:00Z","price":"1.1193","proto":"CAsS…"}`.
  `proto` is the data: the bytes the live service returned, base64. The
  other fields are a readable summary, and a test checks that they agree
  with `proto`.
- **Timestamps.** FX closes are stamped 00:00 UTC. SOFR fixings are
  stamped at midnight New York (04:00 or 05:00 UTC), so their UTC date is
  the fixing date.
- **SOFR as the USD rate.** USD uses the SOFR fixing on or before the trade
  date, flat for every tenor. That is a simplification: a real
  implementation would use a SOFR OIS curve.

### Illustrative deposit rates (not market data)

FinTekkers holds no deposit or OIS rates for EUR, GBP, JPY, CHF, CAD or
AUD. `data/deposit-rates.json` holds round, hand-picked numbers (percent,
simple, on each currency's money-market basis) so that the forward-points
maths has inputs. **They are illustrative, not market data**, and the file
says so in its `note` field. Replace them with a real curve before using
the output for anything.

### Holiday calendars

FinTekkers exposes only the US_SIFMA calendar (through valuation-service),
so `scripts/holidays.ts` generates one list per currency from published
rules. Only weekday closures are kept. Easter uses the Gregorian computus,
and the Japanese equinoxes use the standard 1980–2099 approximation. A test
checks that the shipped files equal the generator's output and spot-checks
known dates.

| CCY | Centre | Rules |
| --- | --- | --- |
| USD | New York (Federal Reserve) | The 11 Federal Reserve holidays. A Sunday holiday moves to Monday; a Saturday one is not moved (Fedwire is open the Friday before). |
| EUR | TARGET | TARGET2 closing days: 1 Jan, Good Friday, Easter Monday, 1 May, 25 and 26 Dec. Never moved. |
| GBP | London | England and Wales bank holidays (gov.uk rules), with substitute days. |
| JPY | Tokyo | National holidays, including citizens' and substitute holidays, plus the bank closures on 2–3 Jan and 31 Dec. |
| CHF | Zurich | SIX SIC closing days: 1–2 Jan, Good Friday, Easter Monday, 1 May, Ascension, Whit Monday, 1 Aug, 25–26 Dec. |
| CAD | Toronto | Ontario bank holidays: the federal statutory days (including 30 Sep and 11 Nov), plus Family Day and the Civic Holiday, with substitute days. |
| AUD | Sydney | New South Wales bank holidays, including the August Bank Holiday. Anzac Day is not moved off a weekend. |

These are rule-based approximations. They do not include one-off closures,
such as royal funerals or special proclamations. Outside 2025–2027 only
weekends are known, and the page warns about this.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

The recorder sends `closes.ts`'s own request builders to the two services.
It saves the messages unchanged and stops on a truncated or warned
response. SOFR is read from 2025-10-01 (it goes back to 2018). The
recorder also rewrites `data/holidays/` (no network).
`data/deposit-rates.json` is hand-written and the recorder doesn't touch
it.

## Mocked RPCs

Both RPCs are served on one port. Unimplemented RPCs return
`UNIMPLEMENTED`. The semantics are copied from `sigma-moves/`, which
follows ledger-service and price-service-rust. See that README for the
details.

- **`fintekkers.services.security_service.Security/Search`:**
  - filters are ANDed;
  - the page uses `IDENTIFIER EQUALS`: `EXCH_TICKER` "EUR/USD" etc., and
    `SERIES_ID` "SOFR";
  - it returns the latest version of each security as of `as_of`;
  - a request with no filter and no UUIDs gets `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - bounds: `as_of`, `date_range` and `horizon`, all inclusive;
  - newest first;
  - `limit`: unset gives 1,000 rows with the default-limit warning; values
    above 10,000 are clamped silently;
  - `truncated` / `row_cap` are set when more rows matched;
  - an unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.
- Holidays and deposit rates are not gRPC data. The page's server load
  (`web/src/lib/server/fx.ts`) reads them from `data/`.

## Verification (7 Dec 2026)

- **`npm test`:** 7 files, **76 tests pass**, with the guard loaded:
  - cross 9, calendar 16, holidays 10, forwards 13, page-load 8;
  - services 15, offline guard 5.
- **`npm run test:offline`:** 76 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**;
  - EUR/USD on 9 Oct 2026 showed spot 1.11930, value Tue 13 Oct, and 3M
    outright 1.12474 (+54.36 pts) for value Wed 13 Jan 2027;
  - switching to EUR/JPY showed spot 177.230, value Wed 14 Oct (Tokyo
    Sports Day skipped), and 3M −52.28 pts.
- **Hand-checked figures** are in the test files:
  - `forwards.test.ts` checks CIP against values worked out by hand and
    with Python `decimal`;
  - `page-load.test.ts` checks EUR/JPY = 1.1193 × 158.34 = 177.229962, and
    EUR/USD 3M: 92 days, F = 1.124736198, +54.362 pts.
