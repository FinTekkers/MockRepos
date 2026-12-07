# fx-revaluation

A standalone, offline **starter project** for multi-currency revaluation:
an **illustrative** book of cash and securities in EUR, GBP, JPY, CHF, CAD,
AUD and USD, revalued to USD on FinTekkers' recorded FX spot closes, with
the change in value between two dates split into a **local (price) effect,
an FX effect and a cross term**, by currency and by position.

It is not a copy of a live fintekkers.org page. It follows the same layout
and rules as the other folders: recorded data, a mock gRPC backend, and a
SvelteKit page, with no database and no network access at run or test time.
The logic is deliberately small: plain functions in `web/src/lib/reval/`,
each file with an **"Extend here"** note.

> **The book and its local prices are not real.** `data/book.json` is a
> hand-picked illustrative portfolio with generic placeholder names, and
> `data/local-prices.json` holds **synthetic** prices (seeded random walks),
> **not market data**. Only the FX closes are recorded data.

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
| Web app (the page) | http://127.0.0.1:5208/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50085 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

On the page you pick a **From** and a **To** date (defaults: the first and
last recorded FX closes, 14 Oct 2025 and 9 Oct 2026). It shows:

- a one-line summary: book value in USD at both dates and the local / FX /
  cross split of the change;
- a **by-currency table**: USD-per-unit at both dates (and which pair, with
  `1 ÷ USD/JPY` for the inverted quotes), the FX move, MV from / to, local,
  FX, cross and total, plus an "All" row;
- **bars by currency**: local, FX and cross on one zero-centred USD axis
  (hover a bar for its value);
- a **by-position table**: quantity, local price from → to, and the split.

A date with no FX close (a weekend, or after 9 Oct 2026) uses the latest
close before it, and the page says so.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (quote conventions, attribution, formatting, the synthetic data), the mock services (in-process), reads over loopback gRPC (services and the page's server load), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run synthetic` | Regenerates `data/local-prices.json` (deterministic, no network). |
| `npm run record` | Re-records the FX data from the live services (the only command allowed to leave loopback). |

## The starter logic (`web/src/lib/reval/`)

| File | What it does |
| --- | --- |
| `fx.ts` | `usdPerUnit(currency, pair, rate)`: the quote-convention rule. `fxOn(pairs, currency, date)`: the close on or before a date, as USD per unit, with the pair, the quoted rate, whether it was inverted and the close date used. `closeOn`, `parsePair`, `describeFix`. |
| `attribution.ts` | `split(L0, X0, L1, X1)`, `valuePosition`, `localPriceOn`, and `attribute(book, prices, pairs, from, to)`: per position, per currency and in total, with stale-close notes. |
| `format.ts`, `types.ts` | Display helpers and shared types. |

**Quote conventions.** The pairs are recorded as the market quotes them:

| Pair | Quoted as | USD per 1 unit |
| --- | --- | --- |
| EUR/USD, GBP/USD, AUD/USD | USD per 1 EUR/GBP/AUD | = rate |
| USD/JPY, USD/CHF, USD/CAD | JPY/CHF/CAD per 1 USD | = 1 ÷ rate |

**Attribution.** With L the local market value (quantity × local price) and
X the USD per unit:

    MV = L × X
    ΔMV = (L1 − L0)·X0          local (price) effect, at the old rate
        + L0·(X1 − X0)          FX effect, on the old local value
        + (L1 − L0)·(X1 − X0)   cross term

The three parts sum to ΔMV exactly. Cash is all FX effect; USD positions
are all local effect.

**Simplifications** (each an "Extend here" in the code):

- quantities are constant between the dates: no trades, flows or income;
- one-period split between the two dates (not daily-linked), so the cross
  term can be sizeable over a year;
- USD base only; FX closes are the recorded daily closes (stamped 00:00
  UTC), not a 4pm London fixing;
- securities' local prices are synthetic.

## Data

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the six `FX_SPOT` (product type 41) `SecurityProto`s, by `EXCH_TICKER` | 4.2 KB |
| `data/prices/<PAIR>.jsonl` (6 files) | 249 `PriceProto` daily closes per pair, 2025-10-14 → 2026-10-09, oldest first | 46.8 KB each, 281 KB in total |
| `data/index.json` | provenance and per-pair uuid, row count, first/last close | 2.6 KB |
| `data/book.json` | **illustrative** book: 14 positions, cash and one security per currency | 2 KB |
| `data/local-prices.json` | **synthetic** local prices for the 7 securities on the 249 FX dates | 14 KB |

About 330 KB in total.

- **FX closes: copied, own copy.** `securities.jsonl` (minus the SOFR line)
  and the six `prices/*.jsonl` files were copied unchanged from
  [`fx-forwards/data`](../fx-forwards/), which recorded them on 7 Dec 2026,
  19:39 UTC, over gRPC from ledger-service (127.0.0.1:8082) and
  price-service (127.0.0.1:8083). `index.json` records this in
  `copiedFrom`. `npm run record` (adapted from fx-forwards' recorder,
  pairs only) refreshes this project's own copy from the live services.
- **The live FX loader stopped on 9 Oct 2026**, so the closes end there.
- Each message line is
  `{"asOf":"2026-10-09T00:00:00Z","price":"1.1193","proto":"CAsS…"}`;
  `proto` is the data (the bytes the service returned, base64) and a test
  checks the readable fields agree with it.
- **Synthetic prices.** `scripts/synthetic-prices.ts` generates geometric
  random walks (mulberry32 PRNG, seed 20261207) from round start prices,
  rounded to 2 decimals (0 for JPY), on the FX dates. A test checks the
  shipped file equals the generator's output. Both data files carry
  `"illustrative": true` and a note saying they are not real.

## Mocked RPCs

Both served on one port; anything else is `UNIMPLEMENTED`. Copied
unchanged from `fx-forwards/` (itself from `sigma-moves/`, which follows
ledger-service and price-service-rust):

- **`Security/Search`:** the page uses `IDENTIFIER EQUALS` with
  `EXCH_TICKER` "EUR/USD" etc.; latest version as of `as_of`; an empty
  request is `INVALID_ARGUMENT`.
- **`Price/Search`:** `SECURITY_ID` and `AS_OF` filters; `as_of`,
  `date_range`, `horizon` bounds (inclusive); newest first; `limit` (unset:
  1,000 with the default-limit warning; above 10,000 clamped);
  `truncated` / `row_cap`; unsupported filters rejected.
- Errors end the stream with `call.emit("error", …)`.
- The book and synthetic prices are not gRPC data; the server load
  (`web/src/lib/server/reval.ts`) reads them from `data/`.

## Offline

Same setup as `sigma-moves/` and `fx-forwards/`: `shared/offline-guard.mjs`
(unchanged) blocks any non-loopback socket, DNS lookup or fetch in vitest,
both dev processes and the mock server; `npm run test:offline` runs the
suite in a loopback-only network namespace (`unshare -rn`, else
`sudo -n unshare -n`); `.npmrc` turns off npm's update/funding/audit calls;
fonts come from `@fontsource/*`; no CDN, analytics or chart library (the
bars are inline SVG).

## Layout

```
data/            FX messages (copied from fx-forwards), illustrative book, synthetic prices
shared/          ledger.ts (the one ledger-models loader), offline-guard.mjs
mock-services/   Security.Search + Price.Search over data/ (copied), tests
web/src/lib/reval/   the starter logic
web/src/lib/server/  closes.ts (gRPC reads, from fx-forwards), reval.ts (the server load)
web/src/routes/      +page.svelte, +page.server.ts, reduced +layout.svelte
web/src/tests/       fx, attribution, format, synthetic-data, page-load
scripts/         dev.mjs, test-offline.sh, record.ts, synthetic-prices.ts
```

`@fintekkers/ledger-models` **1.1.77**, the same version as the other
projects.

## Verification (7 Dec 2026)

- **`npm test`:** 7 files, **52 tests pass** (fx 9, attribution 12,
  format 2, synthetic-data 4, page-load 5, services 15, offline guard 5).
- **`npm run test:offline`:** 52 pass, through `sudo unshare -n`.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed as expected; headless Chromium loaded the page with 0 non-loopback
  requests, 0 failed requests and 0 console errors, and showed USD
  2,317,894 → 2,426,477 (+108,583): local +141,114, FX −29,922,
  cross −2,609 for 14 Oct 2025 → 9 Oct 2026.
- **Independent computation.** `page-load.test.ts` checks every currency's
  local / FX / cross / total and the book MVs against Python `decimal`
  (40 digits) run on the same files, e.g. the Japan equity (3,000 shares,
  3,000 → 5,073 JPY, USD/JPY 151.77 → 158.34): local
  6,219,000 / 151.77 = 40,976.477565, FX 9,000,000 × (1/158.34 − 1/151.77)
  = −2,460.544956, cross −1,700.236564. `attribution.test.ts` has small
  worked examples done by hand.
