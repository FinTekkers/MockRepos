# fund-nav

A **starter project** for fund accounting: the daily NAV of a small
**illustrative** fund, fee accruals, forward-priced subscriptions and
redemptions, and optional swing pricing. It is a starting point, not a
product. The logic is small, tested and marked **"Extend here"** where it
stops.

This is not a copy of a live fintekkers.org page, and **there is no gRPC**:

- The fund, its holdings, starting cash, units, fee terms and every investor
  order are **made up** (`data/fund.json`, `data/orders.json`, both labelled
  in the file and on the page).
- The prices are **real recorded FinTekkers closes** for SPY, XLK and two
  Treasuries, copied from other MockRepos folders (see
  [Data](#data)). The server load reads them from `data/prices/` directly,
  decoding each recorded `PriceProto` with `@fintekkers/ledger-models`,
  instead of serving them from a mock Price.Search. This follows `request/`'s
  no-gRPC SvelteKit layout. Add a mock gRPC server (as in
  `portfolio-performance/`) if the page should read prices over the wire.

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
| Web page | http://127.0.0.1:5212/ (`WEB_PORT` to change; binds 127.0.0.1 only) |
| gRPC | none |
| Data folder | `data/` (`FUND_DATA_DIR` to change) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests for the NAV logic, bonds, dealing, the server load and the offline guard, with the guard loaded. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `svelte-check` (TypeScript and Svelte). |

## Offline

The same as in `sigma-moves/`: `shared/offline-guard.mjs` is loaded by vitest
(`setupFiles`) and by the Vite process `npm run dev` starts
(`NODE_OPTIONS=--import`), and throws on any non-loopback socket, DNS lookup
or fetch. Fonts are local (`@fontsource`). `npm run test:offline` runs the
tests in a loopback-only namespace (`unshare -rn`, or `sudo -n unshare -n` as
on the FinTekkers box).

## Layout

```
data/
  fund.json            the ILLUSTRATIVE fund: holdings, cash, units, fees, cut-off, swing terms
  orders.json          SYNTHETIC subscriptions and redemptions (received times, New York)
  prices/*.jsonl       recorded closes: {asOf, price, proto}, proto = base64 PriceProto
  index.json           provenance of the files above
shared/
  ledger.ts            the one loader for @fintekkers/ledger-models (PriceProto decode only)
  offline-guard.mjs    blocks non-loopback network use
web/src/lib/nav/
  nav.ts               runNav: the daily NAV, dealing and unit register ("Extend here")
  bonds.ts             Treasury coupon schedule and ACT/ACT accrued interest
  dealing.ts           forward pricing (cut-off) and swing pricing
  money.ts             decimal.js rounding, calendar-day helpers
  types.ts, format.ts, NavChart.svelte
web/src/lib/server/fund.ts   reads data/, decodes the protos, checks them against the readable copy
web/src/routes/        +page.server.ts (load), +page.svelte (the page), +layout.svelte (shell)
web/src/tests/         nav, bonds, dealing, page-load tests
tests/                 offline-guard test
scripts/               dev.mjs, test-offline.sh
```

Dependencies: `@fintekkers/ledger-models` 1.1.77 (pinned, the same version as
the other folders), `google-protobuf`, `decimal.js`, `@fontsource` IBM Plex.
Dev: SvelteKit 2 / Svelte 4 / Vite 5, vitest, svelte-check, TypeScript.

## Data

| File | What | Source | Rows | Size |
| --- | --- | --- | --- | --- |
| `prices/SPY.jsonl` | SPY daily closes, 1 Sep – 25 Nov 2026 | copied from `portfolio-performance/data/prices/SPY.jsonl` (recorded 7 Dec 2026 from the price service) | 61 | 11.9 KB |
| `prices/XLK.jsonl` | XLK daily closes, same window | copied from `portfolio-performance/data/prices/XLK.jsonl` | 61 | 11.9 KB |
| `prices/91282CJN2.jsonl` | UST 4.375% 30 Nov 2028, FedInvest clean prices | copied from `price-validation/data/prices/91282CJN2.jsonl` | 59 | 12.7 KB |
| `prices/91282CPJ4.jsonl` | UST 4% 15 Nov 2035, FedInvest clean prices | copied from `price-validation/data/prices/91282CPJ4.jsonl` | 59 | 12.6 KB |
| `fund.json` | **illustrative** fund terms | made up | – | 1.1 KB |
| `orders.json` | **synthetic** orders (9) | made up | 9 | 1.5 KB |

The lines are verbatim copies, filtered to the window. The window ends on 25
Nov 2026 because FedInvest end-of-day prices stop after that date. The
Treasuries have no price on 12 Oct and 11 Nov (bond market closed), so the
last close is carried forward and flagged. The bond terms (coupon, maturity)
are taken from `yield-curve/data/securities.jsonl`. The SPY and XLK closes look
dividend-adjusted (see `portfolio-performance/`'s README), so no dividends
are booked. The `data/` folder is 52 KB in total.

## The starter logic

The fund holds 26,000 SPY, 40,000 XLK, $12m face of 91282CJN2, $10m face of
91282CPJ4 and $1.5m cash. It launches on 1 Sep 2026 with 500,000 units (about
$50m, NAV/share about 100). For each NAV date (a day on which both ETFs have a
close), `runNav` in `nav.ts` does the following:

1. **Prices.** Equities are shares × close. Treasuries are face × clean price
   / 100.
2. **Income.** Accrued income is the Treasuries' coupon interest on the NAV
   date, actual/actual: face × coupon/2 × days since the last coupon / days in
   the period. A coupon dated after the previous NAV date is received into
   cash, so the 15 Nov 2026 coupon (a Sunday) arrives on Monday 16 Nov.
3. **Expenses**, using ACT/365 and calendar days since the previous NAV date,
   so a Monday accrues 3 days:
   - management fee = previous post-dealing NAV × 0.75% × days / 365;
   - admin fee = $60,000 × days / 365 (a fixed fee).

   Each is rounded to cents and added to accrued expenses.
4. **NAV** = assets at market + accrued income + cash − accrued expenses.
   **NAV per share** = NAV / units outstanding, to 4 dp.
5. **Dealing (forward pricing).** An order received on a NAV date before
   12:00 New York time deals at that day's NAV per share. One received at or
   after 12:00, or on a weekend or holiday, deals at the next NAV date.
   - Subscriptions buy amount / price units (3 dp, half-up).
   - Redemptions are in units and pay units × price (cents).
   - Cash and units move on the dealing day.
6. **Swing pricing (optional, on by default; the page has a switch).** Net
   flow is subscriptions minus redemptions at NAV per share. If |net flow| /
   NAV > 2%, every order that day deals at NAV per share × (1 ± 0.25%): up on
   a net inflow, down on a net outflow. The difference stays in the fund. In
   the sample, this happens on 16 Sep (net +2.40%) and 21 Oct (net −2.34%).
7. **Month end.** On the last NAV date of each month, accrued expenses are
   paid from cash. NAV does not change.

Simplifications:
- the holdings never trade (flows sit in cash) and cash earns nothing;
- capital settles on the dealing day, not T+n;
- accrual runs to the NAV date, not to settlement;
- no dividends, taxes, share classes or distributions;
- one dealing cut-off and a single swing tier.

**Extend here** (marked in the source):
- trading and cash sweeps, income distribution, share classes, T+n capital
  settlement (`nav.ts`);
- swing tiers, dilution levies, gates (`dealing.ts`);
- T+1 accrual, TIPS and FRNs (`bonds.ts`);
- performance fees (see `fee-calculator/`).

## The page

The page shows:
- a summary: latest NAV, units, NAV/share and its change since launch, fees
  accrued;
- the **NAV per share chart**: dealing days are dots, and swung prices are
  orange with a line from the NAV per share;
- the **capital activity** table: each order's received time, dealing date
  (* marks late orders), price, units and cash;
- the **daily NAV breakdown** table: equities, Treasuries, accrued income,
  cash, accrued expenses, NAV, units, NAV/share, dealing price and net flow,
  with markers for carried prices (†), coupons (‡), fee payments (§) and swung
  days (↑/↓).

All numbers come from `$lib/nav`, computed in the browser.

## Verification (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 5 files, 48 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 5 files, 48 tests passed |
| `npm run check` | svelte-check: 0 errors, 0 warnings |

- **Hand-worked:**
  - a tiny synthetic one-equity fund over a weekend: fees on the
    post-dealing NAV for 3 days, NAV/share, units, redemption cash and the
    swung price;
  - 1 Sep for the real fund: equities, Treasuries, accrued interest (262,500
    × 93/183 and 200,000 × 109/184), NAV 50,263,012.58, NAV/share 100.5260;
  - the 2 Sep fee (1,032.80 + 164.38).
- **Second computation:** an independent Python `Decimal` script (written
  separately from the TypeScript, with the coupon dates hard-coded) gives the
  same NAV, NAV/share, dealing price, units and cash to the cent on 1 Sep,
  16 Sep, 21 Oct, 16 Nov and 25 Nov. The test pins those values.
- **Invariants:** the NAV identity on every row, units reconciling to the
  deals, month-end payments that leave NAV unchanged, and next-day NAV/share
  higher with swing on than off.
- **Provenance:** every close is decoded from its `PriceProto` and must match
  the readable copy. A tampered price is reported as an error and not used.
- `npm run dev` was started and the page rendered (screenshot checked). The
  server was then stopped.
