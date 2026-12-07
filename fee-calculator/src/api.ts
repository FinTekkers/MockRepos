// The REST API, on plain node:http (no framework). createApi returns a
// request listener, so the tests and src/server.ts serve the same thing.
// Same shape as loan-amortization's api.ts.
//
//   GET  /samples              the synthetic sample NAV paths (data/samples.json)
//   GET  /samples/:id          one sample's observations
//   POST /fees/management      management fee for { sample | navs, annualRate, method, aum, dayCount }
//   POST /fees/performance     performance fee for { sample | navs, rate, crystallisation, hurdle, catchUp, highWaterMark }
//   GET  /openapi.json         OpenAPI 3.1 description
//
// Errors are JSON { "error": "..." } with 400 (bad input), 404 (no such
// sample or route), 405 (wrong method) or 413 (body over 1 MB).
// Extend here: auth, saved fund terms, CSV upload of NAV paths.
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { FeeError } from "./errors.js";
import { managementFee, parseManagementTerms } from "./management.js";
import { money } from "./money.js";
import { navsFromBody, type Sample } from "./navs.js";
import { openapi } from "./openapi.js";
import { parsePerformanceTerms, performanceFee } from "./performance.js";

const MAX_BODY = 1024 * 1024;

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
    if (size > MAX_BODY) throw new HttpError(413, "request body over 1 MB");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") throw new FeeError(400, "request body must be a JSON object");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new FeeError(400, "request body is not valid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new FeeError(400, "request body must be a JSON object");
  return body as Record<string, unknown>;
}

const summary = (s: Sample) => ({
  id: s.id,
  name: s.name,
  frequency: s.frequency,
  description: s.description,
  observations: s.navs.length,
  first: { date: s.navs[0].date, nav: money(s.navs[0].nav) },
  last: { date: s.navs[s.navs.length - 1].date, nav: money(s.navs[s.navs.length - 1].nav) },
});

export function createApi(samples: Sample[]): RequestListener {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const method = req.method ?? "GET";
      const only = (allowed: string) => {
        if (method !== allowed) throw new HttpError(405, `use ${allowed}`, { allow: allowed });
      };

      if (parts.length === 1 && parts[0] === "openapi.json") {
        only("GET");
        return send(res, 200, openapi);
      }
      if (parts[0] === "samples" && parts.length === 1) {
        only("GET");
        return send(res, 200, { note: "SYNTHETIC NAV paths: invented numbers, not market data.", samples: samples.map(summary) });
      }
      if (parts[0] === "samples" && parts.length === 2) {
        only("GET");
        const s = samples.find((x) => x.id === parts[1]);
        if (!s) throw new FeeError(404, `no sample with id ${parts[1]}`);
        return send(res, 200, { ...summary(s), navs: s.navs.map((p) => ({ date: p.date, nav: money(p.nav) })) });
      }
      if (parts[0] === "fees" && parts.length === 2 && (parts[1] === "management" || parts[1] === "performance")) {
        only("POST");
        const body = await readJson(req);
        const { navs, sample } = navsFromBody(body, samples);
        const result =
          parts[1] === "management" ? managementFee(navs, parseManagementTerms(body)) : performanceFee(navs, parsePerformanceTerms(body));
        return send(res, 200, { ...(sample ? { sample } : {}), ...result });
      }
      throw new FeeError(404, `no route ${url.pathname}`);
    } catch (e) {
      if (e instanceof FeeError) return send(res, e.status, { error: e.message });
      if (e instanceof HttpError) return send(res, e.status, { error: e.message }, e.headers);
      // eslint-disable-next-line no-console
      console.error(e);
      return send(res, 500, { error: "internal error" });
    }
  };
}
