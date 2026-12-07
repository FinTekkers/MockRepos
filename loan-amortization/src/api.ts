// The REST API, on plain node:http (no framework). createApi returns a
// request listener, so the tests and src/server.ts serve the same thing.
//
//   GET  /loans                       the sample loans (data/loans.json)
//   GET  /loans/:id                   one loan's terms + scheduled payment
//   GET  /loans/:id/schedule          amortization schedule (?extra=, ?lump=&lumpAt=)
//   GET  /loans/:id/payoff?date=      payoff quote (&goodThrough=)
//   POST /loans/quote                 schedule for ad-hoc terms in the body
//   GET  /openapi.json                OpenAPI 3.1 description
//
// Errors are JSON { "error": "..." } with 400 (bad input), 404 (no such
// loan or route), 405 (wrong method) or 413 (body over 64 KB).
// Extend here: auth, persistence (POST /loans to save terms), pagination.
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { LoanError } from "./errors.js";
import { Dec } from "./money.js";
import { openapi } from "./openapi.js";
import { payoffQuote } from "./payoff.js";
import { buildSchedule, scheduleWithExtra, scheduledPayment, type ExtraPrincipal } from "./schedule.js";
import { parseTerms, termsJson, type LoanTerms } from "./terms.js";

const MAX_BODY = 64 * 1024;

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(text);
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: Record<string, string> = {}
  ) {
    super(message);
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "request body over 64 KB");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") throw new LoanError(400, "request body must be JSON loan terms");
  try {
    return JSON.parse(text);
  } catch {
    throw new LoanError(400, "request body is not valid JSON");
  }
}

/** ?extra=, ?lump=, ?lumpAt= (or the same fields in a quote body) as ExtraPrincipal; undefined when none given. */
export function parseExtra(get: (k: string) => unknown): ExtraPrincipal | undefined {
  const amount = (k: string): Dec | undefined => {
    const v = get(k);
    if (v === undefined || v === null || v === "") return undefined;
    let d: Dec;
    try {
      d = new Dec(v as string | number);
    } catch {
      throw new LoanError(400, `${k} must be an amount`);
    }
    if (!d.isFinite() || d.lte(0)) throw new LoanError(400, `${k} must be an amount greater than 0`);
    return d;
  };
  const recurring = amount("extra");
  const lumpAmount = amount("lump");
  const lumpAtRaw = get("lumpAt");
  let lump: ExtraPrincipal["lump"];
  if (lumpAmount !== undefined || (lumpAtRaw !== undefined && lumpAtRaw !== null && lumpAtRaw !== "")) {
    const at = Number(lumpAtRaw);
    if (lumpAmount === undefined || !Number.isInteger(at) || at < 1) {
      throw new LoanError(400, "lump needs lumpAt, the payment number (1 or more) it is paid with");
    }
    lump = { amount: lumpAmount, atPayment: at };
  }
  if (!recurring && !lump) return undefined;
  return { recurring, lump };
}

function scheduleFor(t: LoanTerms, extra: ExtraPrincipal | undefined) {
  const body = extra ? scheduleWithExtra(t, extra) : buildSchedule(t);
  return { loan: termsJson(t), ...body };
}

export function createApi(loans: LoanTerms[]): RequestListener {
  const byId = new Map(loans.map((l) => [l.id, l]));
  const find = (id: string) => {
    const loan = byId.get(id);
    if (!loan) throw new LoanError(404, `no loan with id ${id}`);
    return loan;
  };

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const q = (k: string) => url.searchParams.get(k) ?? undefined;
      const method = req.method ?? "GET";
      const only = (allowed: string) => {
        if (method !== allowed) throw new HttpError(405, `use ${allowed}`, { allow: allowed });
      };

      if (parts.length === 1 && parts[0] === "openapi.json") {
        only("GET");
        return send(res, 200, openapi);
      }
      if (parts[0] !== "loans") throw new LoanError(404, `no route ${url.pathname}`);

      if (parts.length === 1) {
        only("GET");
        return send(res, 200, {
          loans: loans.map((l) => ({
            id: l.id,
            name: l.name,
            kind: l.kind,
            principal: l.principal.toFixed(2),
            annualRate: l.annualRate.toString(),
            payment: scheduledPayment(l).toFixed(2),
          })),
        });
      }
      if (parts.length === 2 && parts[1] === "quote") {
        only("POST");
        const body = await readJson(req);
        const terms = parseTerms(body);
        const raw = body as Record<string, unknown>;
        return send(res, 200, scheduleFor(terms, parseExtra((k) => raw[k])));
      }
      if (parts.length === 2) {
        only("GET");
        const loan = find(parts[1]);
        return send(res, 200, { ...termsJson(loan), payment: scheduledPayment(loan).toFixed(2) });
      }
      if (parts.length === 3 && parts[2] === "schedule") {
        only("GET");
        return send(res, 200, scheduleFor(find(parts[1]), parseExtra(q)));
      }
      if (parts.length === 3 && parts[2] === "payoff") {
        only("GET");
        return send(res, 200, payoffQuote(find(parts[1]), q("date"), q("goodThrough")));
      }
      throw new LoanError(404, `no route ${url.pathname}`);
    } catch (e) {
      if (e instanceof LoanError) return send(res, e.status, { error: e.message });
      if (e instanceof HttpError) return send(res, e.status, { error: e.message }, e.headers);
      // eslint-disable-next-line no-console
      console.error(e);
      return send(res, 500, { error: "internal error" });
    }
  };
}
