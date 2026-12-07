// The REST API, on plain node:http (no framework). createApi returns a
// request listener, so the tests and src/server.ts serve the same thing.
//
//   POST /repo/quote   start cash, repo interest, repurchase price, coupons
//                      body: trade terms (+ closeDate for an open repo),
//                      or { "sampleId": "...", "closeDate"?: "..." }
//   POST /repo/mtm     mark-to-market and margin call
//                      body: trade terms + valuationDate, valuationPrice
//                      (clean, per 100), minimumTransfer?; or { "sampleId",
//                      valuationDate?, valuationPrice?, minimumTransfer? } (missing fields come
//                      from the sample's example)
//   GET  /samples      the sample trades, each with its quote and mtm
//
// Errors are JSON { "error": "..." } with 400 (bad input), 404 (no such
// sample or route), 405 (wrong method) or 413 (body over 64 KB).
// Extend here: auth, persistence (save trades), a daily MTM run over a book.
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { parseDate } from "./dates.js";
import { RepoError } from "./errors.js";
import { markToMarket, quote } from "./repo.js";
import { parseMtmInputs, type Sample } from "./samples.js";
import { parseTrade, type RepoTrade } from "./trade.js";

const MAX_BODY = 64 * 1024;

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body, null, 2));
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

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "request body over 64 KB");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") throw new RepoError(400, "request body must be JSON");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new RepoError(400, "request body is not valid JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new RepoError(400, "request body must be a JSON object");
  return body as Record<string, unknown>;
}

const present = (v: unknown) => v !== undefined && v !== null && v !== "";

export function sampleResult(s: Sample) {
  return {
    quote: quote(s.trade, s.trade.endDate ? undefined : s.closeDate),
    mtm: markToMarket(s.trade, s.mtm.valuationDate, s.mtm.valuationPrice, s.mtm.minimumTransfer),
  };
}

export function createApi(samples: Sample[]): RequestListener {
  const byId = new Map(samples.map((s) => [s.trade.id, s]));
  const sample = (id: unknown) => {
    const s = typeof id === "string" ? byId.get(id) : undefined;
    if (!s) throw new RepoError(404, `no sample trade with id ${String(id)}`);
    return s;
  };
  /** The body's trade: a sample by id, or inline terms. */
  const tradeOf = (body: Record<string, unknown>): { trade: RepoTrade; s?: Sample } => {
    if (present(body.sampleId)) {
      const s = sample(body.sampleId);
      return { trade: s.trade, s };
    }
    return { trade: parseTrade(body) };
  };

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const method = req.method ?? "GET";
      const only = (allowed: string) => {
        if (method !== allowed) throw new HttpError(405, `use ${allowed}`, { allow: allowed });
      };

      if (path === "/samples") {
        only("GET");
        return send(res, 200, { samples: samples.map((s) => ({ id: s.trade.id, name: s.trade.name, ...sampleResult(s) })) });
      }
      if (path === "/repo/quote") {
        only("POST");
        const body = await readJson(req);
        const { trade, s } = tradeOf(body);
        const close = present(body.closeDate) ? parseDate(body.closeDate, "closeDate") : trade.endDate ? undefined : s?.closeDate;
        return send(res, 200, quote(trade, close));
      }
      if (path === "/repo/mtm") {
        only("POST");
        const body = await readJson(req);
        const { trade, s } = tradeOf(body);
        const ex = s?.mtm;
        const inputs = parseMtmInputs({
          valuationDate: present(body.valuationDate) ? body.valuationDate : ex?.valuationDate.toISODate(),
          valuationPrice: present(body.valuationPrice) ? body.valuationPrice : ex?.valuationPrice.toString(),
          minimumTransfer: present(body.minimumTransfer) ? body.minimumTransfer : ex?.minimumTransfer.toString(),
        });
        return send(res, 200, markToMarket(trade, inputs.valuationDate, inputs.valuationPrice, inputs.minimumTransfer));
      }
      throw new RepoError(404, `no route ${url.pathname}`);
    } catch (e) {
      if (e instanceof RepoError) return send(res, e.status, { error: e.message });
      if (e instanceof HttpError) return send(res, e.status, { error: e.message }, e.headers);
      // eslint-disable-next-line no-console
      console.error(e);
      return send(res, 500, { error: "internal error" });
    }
  };
}
