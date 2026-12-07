# corporate-actions

A standalone, offline **starter project** for corporate actions. It
applies regular cash dividends, a special dividend, a 3-for-1 split, a
1-for-4 reverse split and a spin-off to a daily price series, and works
out:

- each action's backward adjustment factor;
- the cumulative factor, and the adjusted prices and volumes;
- a total-return index with dividends reinvested;
- what a 250-share holding is entitled to on each ex-date and pay date.

**All of the data is synthetic:** the company, its actions and its price
series are invented, and labelled as such in the file and on the page.
FinTekkers has no corporate-actions data.

It is not a copy of a live fintekkers.org page. It follows the layout of
the no-gRPC projects (`request/`): a SvelteKit page, the offline guard and
`test:offline`, and no gRPC or database.

The logic is deliberately small. It is plain functions in
`web/src/lib/ca/actions.ts`, with an **"Extend here"** note.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network**, to fetch packages from the public
npm registry.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5207/ (`WEB_PORT` to change it) |
| gRPC | none |

What's on the page, from top to bottom:

- **Summary:** the raw, adjusted and total return over the two years.
- **Chart:** the raw close, the adjusted close and the total-return index
  in one chart, in dollars on one axis. The total-return index is rebased
  to the first adjusted close. Ex-dates are marked, and hovering over a
  marker names the action.
- **Factor table:** for each action, the previous close, the price and
  volume factors, and the cumulative factors.
- **Entitlement timeline:** for a holding of 250 shares bought on the
  first day, it shows each ex-date and pay date, the share count, cash
  (dividends and cash in lieu) and the spin-off shares received.

| Script | What it does |
| --- | --- |
| `npm test` | Hand-worked cases, the generated series against an exact-fraction Python check, the chart spec, a check that `data/` is reproducible, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace where only loopback is up. |
| `npm run check` | svelte-check. |
| `npm run web` | The web app with the guard loaded (the same as `dev`). |
| `npm run generate` | Rewrites `data/series.json` from `scripts/generate.ts` (deterministic). |

## The starter logic (`web/src/lib/ca/actions.ts`)

**Backward adjustment.** The latest price stays as traded. Every price
before an ex-date is multiplied by that action's factor, and the factors
multiply going back in time.

| Action | Price factor | Volume factor |
| --- | --- | --- |
| Split, r new shares per old (3-for-1: r = 3; 1-for-4 reverse: r = 0.25) | 1 / r | r |
| Cash or special dividend D | 1 − D / C | 1 |
| Spin-off: k new shares worth S each on the ex-date | 1 − k·S / C | 1 |

In the table, C is the **raw close on the trading day before the
ex-date**. The cumulative factor for a date t is the product of the
factors of every action with an ex-date after t. Actions on the same day
multiply. The adjusted close is raw × cumulative, and the adjusted volume
is raw × cumulative volume factor.

The functions:

| Function | What it does |
| --- | --- |
| `eventFactor` | One action's price and volume factors. |
| `factorTable` | Every action, oldest first, with its cumulative factors. |
| `adjustSeries` | Each bar's factors, adjusted close and adjusted volume. |
| `totalReturnIndex` | Dividends and spin-off value reinvested at the ex-date close: the day's growth is (P_t·r + D + k·S) / P_{t−1}, where r is that day's split ratio. |
| `entitlements` | A holding's events: see below. |

`entitlements` works like this:

- **Dividends.** The amount is fixed on the ex-date (the shares held at
  the previous close) and the cash arrives on the pay date.
- **Splits.** They change the share count on the ex-date. A fractional
  share is paid as cash in lieu at that day's close.
- **Spin-offs.** The new shares arrive on the pay date, with any fraction
  in cash at the spin-off price.

**Simplifications:**

- **Adjusted return vs total return.** The adjusted-close return on a
  dividend day is P_t / (P_{t−1} − D). The total-return index's return is
  (P_t + D) / P_{t−1}. They differ only on ex-dates, slightly (−7.54 % vs
  −7.55 % over the two years), and the page shows both.
- **Spin-off value.** It is treated like a dividend: 1 − k·S / C. Some
  vendors use P_ex / (P_ex + k·S) instead.
- **Not included:** taxes and withholding, DRIP at the pay-date price,
  rights issues, stock dividends, mergers, ticker changes, cost-basis
  allocation across a spin-off, and forward adjustment. They are listed
  under "Extend here".

## Data (SYNTHETIC)

| File | Contents | Size |
| --- | --- | --- |
| `data/series.json` | "Example Corp" (EXMP): 12 invented actions and 522 invented daily bars (close, volume) | 32 KB |

- **Generated by `scripts/generate.ts`.** It is seeded and deterministic,
  and a test checks that the file is exactly what the script writes.
- **Trading days.** The days are Monday to Friday, 2 Jan 2024 to
  31 Dec 2025, with no exchange holidays.
- **How each close is made.** Take the previous close. Subtract any
  distribution going ex that day and divide by any split ratio. Then
  apply a lognormal daily move (drift 0.03 %, volatility 1.5 %) and round
  to the cent.
- **Volume.** Lognormal around 2 million shares, scaled by the splits so
  far.
- **The actions:**
  - quarterly cash dividends: $0.45, then $0.15 after the split, then
    $0.60 after the reverse split;
  - a 3-for-1 split on 15 Jul 2024;
  - a $2.00 special dividend, ex 20 Dec 2024 and paid 10 Jan 2025;
  - a spin-off on 1 May 2025 of 0.2 SPNC per share, at $18.00;
  - a 1-for-4 reverse split on 2 Sep 2025.

No FinTekkers data and no `@fintekkers/ledger-models` messages are used:
there is nothing to record, and nothing is mocked.

## Offline: enforced, not just documented

- **Guard:** `shared/offline-guard.mjs` (copied unchanged from
  `request/`) blocks every non-loopback socket, DNS lookup and fetch. It
  is loaded:
  - by vitest (`setupFiles`);
  - by the Vite process that `npm run dev` starts (`NODE_OPTIONS=--import`).

  `tests/offline-guard.test.ts` checks that it works.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn` first and falls back to `sudo -n unshare -n`. On
  the FinTekkers box it takes the `sudo` path.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The fonts (`@fontsource/*`) and Plotly (`plotly.js-dist`) are served
    from `node_modules`.
  - There are no CDNs, analytics or Google Fonts.

## Layout

```
data/series.json   the synthetic company, actions and bars
shared/            offline-guard.mjs (from request/)
web/               SvelteKit app
  src/routes/      +page.svelte, +page.server.ts, reduced +layout.svelte (from correlation-matrix)
  src/lib/ca/      actions.ts (the starter logic), types.ts, charts.ts, format.ts
  src/lib/server/  ca.ts (reads data/, runs the logic)
  src/components/  PlotlyChart.svelte (from correlation-matrix)
  src/tests/       actions (hand-worked), series (data + Python-checked figures)
tests/             offline guard
scripts/
  dev.mjs, test-offline.sh   from request/ (no outbox)
  generate.ts      writes data/series.json
  check_factors.py independent check with exact fractions
```

Copied from other projects: `request/` (layout, guard, `dev.mjs`,
`test-offline.sh`, `.npmrc`, guard test) and `correlation-matrix/`
(`+layout.svelte`, `ft-theme.css`, `PlotlyChart.svelte`, page styling).
Plotly is `plotly.js-dist` 2.35.

## Verification (7 Dec 2026)

- **`npm test`:** 3 files, **39 tests pass**, with the guard loaded:
  - actions (hand-worked) 20;
  - series 14;
  - offline guard 5.
- **`npm run test:offline`:** 39 tests pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**;
  - the chart, the factor table and the timeline all rendered.
- **Hand-worked example** (`actions.test.ts`). Closes are 100, 102, 51
  and 52, with a $2 dividend ex on day 2 and a 2-for-1 split ex on day 3:
  - dividend factor 1 − 2/100 = 0.98; split factor 0.5;
  - cumulative factors 0.49, 0.5, 1, 1, so the adjusted closes are 49,
    51, 51, 52;
  - adjusted volume × 2 before the split;
  - total-return index 100, 104, 104, 106.04.

  Also checked by hand:
  - spin-off factor 1 − 0.2 × 18 / 27.62 = 0.869660;
  - reverse split cash in lieu: 62.5 shares → 62 shares + $25.50;
  - spin-off fraction: 100 × ⅓ → 33 new shares + $3.
- **Independent check:** `python3 scripts/check_factors.py` recomputes
  everything from `data/series.json` with Python's exact `Fraction`. It
  agrees with `series.test.ts` to 1e-11 or better:
  - **Price factors:** 0.995135 (first $0.45 dividend on 92.50), 1/3,
    0.932387 (the $2 special on 29.58), 0.869660 (the spin-off) and 4
    (the reverse split).
  - **Cumulative factors:** 1.037245 before 14 Mar 2024 and 3.141717
    before 12 Sep 2024. The first adjusted close is 124.469 against a raw
    120.00.
  - **Returns:** raw −4.09 %, adjusted −7.54 %, total-return index
    92.446 (−7.55 %).
  - **Holding:** 250 → 750 shares → 150 SPNC → 187 shares + $46.18 cash
    in lieu. Cash in total is $2,445.58: $225 + $1,950 + $224.40 in
    dividends, plus $46.18.
