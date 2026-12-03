# request

A standalone, offline copy of **https://www.fintekkers.org/free/request**:
the "Request a free analysis" form, with its validation, honeypot and per-IP
rate limit. On the live site each valid request is emailed through Gmail
SMTP; here the mailer is a mock that writes each request as a JSON file to
`outbox/`. No SMTP, no credentials, no network at run or test time.

**This page has no gRPC data**, so unlike `sigma-moves/` there is no
`mock-services/`, no `data/`, no `scripts/record.ts` and no
`@fintekkers/ledger-models` dependency (nothing would load it). The offline
guard, `npm run test:offline` and `offline-guard.test.ts` are kept.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5179/free/request (`/` and `/free` redirect there; `WEB_PORT` to change) |
| Outbox | `outbox/*.json`, one file per sent request (`OUTBOX_DIR` to change; `OUTBOX_DIR=off` gives the live "not configured" 503) |

| Script | What it does |
| --- | --- |
| `npm test` | The page's action test (copied from ui-service, adapted to the outbox) and the offline guard test. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run web` | The web app on its own, with the guard loaded (same as `dev`). |

## Offline

Same as `sigma-moves/` (see its README):

- `shared/offline-guard.mjs` is loaded by vitest (`setupFiles`) and by the
  Vite process `npm run dev` starts (`NODE_OPTIONS=--import`); any
  non-loopback socket, DNS lookup or fetch throws.
- `tests/offline-guard.test.ts` checks the guard.
- `npm run test:offline` runs in a loopback-only namespace (`unshare -rn`,
  else `sudo -n unshare -n` as on the FinTekkers box).
- IBM Plex comes from `@fontsource/*`; there is no Plotly on this page.

## Layout

```
web/src/routes/free/request/+page.svelte     the page (unchanged copy)
web/src/routes/free/request/+page.server.ts  the form action (one log line changed)
web/src/routes/+page.server.ts, free/+page.server.ts  added: redirect to /free/request
web/src/routes/+layout.svelte                reduced shell: theme, local fonts, content column
web/src/lib/free/request.ts                  fields, options, limits (unchanged)
web/src/lib/server/free-request.ts           validation (yup), email body, rate limit (unchanged)
web/src/lib/server/gmail.ts                  CHANGED: outbox mock instead of nodemailer/Gmail
web/src/lib/server/mail-html.ts              HTML escaping (unchanged)
web/src/lib/styles/ft-theme.css, ft-form.css (unchanged)
web/src/tests/free-request-action.test.ts    the action test, adapted to the outbox
tests/offline-guard.test.ts                  the guard test
shared/offline-guard.mjs                     the guard
```

## Sources

Copied from ui-service `origin/main` with `git show`:
`src/routes/free/request/+page.svelte`, `+page.server.ts`,
`src/lib/free/request.ts`, `src/lib/server/free-request.ts`,
`src/lib/server/gmail.ts`, `src/lib/server/mail-html.ts`,
`src/lib/styles/ft-form.css`, `src/lib/styles/ft-theme.css`,
`src/tests/free-request-action.test.ts`. Changed files say what changed at
the top.

## The mock mailer

`web/src/lib/server/gmail.ts` keeps the live module's exports
(`GmailTransport`, `GmailMessage`, `gmailUser`, `getGmailTransport`), so the
action and `free-request.ts` run unchanged:

- `sendMail(message)` writes `outbox/<ISO time>-<id>.json` holding
  `{ sentAt, from, to, replyTo, subject, text, html }` exactly as
  `buildRequestEmail` built it;
- `getGmailTransport()` returns null only when `OUTBOX_DIR=off` (live: no
  Gmail credentials), so the action answers 503 and takes no rate-limit slot;
- a write failure (e.g. an outbox path that can't be created) is the live
  failed send: a 500 that gives the rate-limit slot back;
- From is `MOCK_MAIL_FROM` (default `free-requests@mock.invalid`); To is
  `FREE_REQUEST_TO` or `dave@fintekkers.org`, as live. Nothing is sent to it.

Kept as on the live site: yup validation (title ≤ 120, description ≤ 2,000
with CRLF counted once, URL, email, kind, use case), the `website` honeypot
(silent success, no mail), 5 requests per IP per hour in process memory
(silent success over the limit), HTML escaping and subject header-injection
protection.

## Tests (3 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 2 files, 26 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 2 files, 26 tests passed |
| `npm run check` | 0 errors, 0 warnings |

The action test is ui-service's, with the nodemailer mock replaced by reading
the outbox: `sendMail` call counts become outbox file counts, "no Gmail
credentials" becomes `OUTBOX_DIR=off`, and a failed send is an outbox under a
regular file. The failed-send test expects 5 files where ui-service counts 6
`sendMail` calls (a failed send writes nothing). The header-injection check
still renders the message with nodemailer's in-memory `streamTransport`
(dev dependency only). One test was added for the outbox file itself.

## Verification (3 Dec 2026)

`npm run dev` inside the namespace (`sh scripts/test-offline.sh ...`), with
headless Chromium (ui-service's Playwright) in the same namespace:

- `/` redirected to `/free/request`, status 200; 91 requests, **0
  non-loopback**;
- an invalid email showed "Enter a valid email"; a valid submit showed
  "Thanks — we've got your request" and wrote one `outbox/*.json`.

Compared with the live page's HTML (www.fintekkers.org/free/request, same
day): every visible string matches (eyebrow, title, lede, the three kinds,
labels, `0 / 2,000` counter, the seven use-case options, email help, both
sidebar cards, button) and the `maxlength`s (120, 2000, 2000) match.

Limitations: no nav, header, footer or analytics (main content only); the
confirmation's "Back to the free data explorer" link (`/free`) redirects to
the form, as the explorer is not part of this project; the rate limit is per
dev-server process, as live.
