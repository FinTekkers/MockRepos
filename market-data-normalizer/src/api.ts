// The REST API, on plain node:http (no framework). createApi returns a
// request listener, so the tests and src/server.ts serve the same thing.
// Same shape as fix-parser/src/api.ts (itself from loan-amortization).
//
//   POST /normalize?format=<id>   a vendor file (the raw body) -> PriceProtos, row by row
//        &asOf=<ISO instant>      optional: overrides the file's as-of for the stale check
//        &maxAgeHours=<n>         optional: stale threshold (default 24)
//        &sample=<file>           optional: normalise a bundled sample instead of the body
//   GET  /formats                 the three formats: layout, mapping, sample file
//   GET  /samples                 the synthetic sample files
//   GET  /samples/:file           one sample, raw
//   GET  /openapi.json            OpenAPI 3.1 description
//
// Errors are JSON { "error": "..." }: 400 (bad query or empty body), 404
// (no such route or sample), 405 (wrong method), 413 (body over 1 MB), 422
// (the file cannot be read as that format at all). A file that parses has
// its bad rows reported as "rejected" in a 200 answer, never dropped.
// Extend here: auth, many files per call, writing the prices to
// PriceService, an /identifiers endpoint to manage the map.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { FORMATS, formatById } from "./normalize/formats.js";
import { createLookup, type IdentifierFile } from "./normalize/identifiers.js";
import { normalize } from "./normalize/price.js";
import { FileFormatError } from "./normalize/types.js";
import { openapi } from "./openapi.js";

const MAX_BODY = 1024 * 1024;

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body, null, 2));
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "request body over 1 MB");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export interface ApiData {
  identifiers: IdentifierFile;
  /** data/samples/: file name -> contents. */
  samples: Map<string, string>;
}

export function loadData(dir: string): ApiData {
  const sampleDir = join(dir, "samples");
  const samples = new Map(readdirSync(sampleDir).sort().map((f) => [f, readFileSync(join(sampleDir, f), "utf8")] as const));
  return { identifiers: JSON.parse(readFileSync(join(dir, "identifiers.json"), "utf8")), samples };
}

export function createApi(data: ApiData): RequestListener {
  const lookup = createLookup(data.identifiers);
  const sample = (name: string) => {
    const text = data.samples.get(name);
    if (text === undefined) throw new HttpError(404, `no sample named ${name}`);
    return text;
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
      const route = parts.join("/");

      if (route === "openapi.json") {
        only("GET");
        return send(res, 200, openapi);
      }
      if (route === "formats") {
        only("GET");
        return send(res, 200, { formats: FORMATS.map(({ parse: _parse, ...info }) => info) });
      }
      if (route === "samples") {
        only("GET");
        return send(res, 200, {
          synthetic: true,
          samples: [...data.samples.keys()].map((file) => ({ file, format: FORMATS.find((f) => f.sample === file)?.id ?? null })),
        });
      }
      if (parts.length === 2 && parts[0] === "samples") {
        only("GET");
        const text = sample(parts[1]);
        const type = FORMATS.find((f) => f.sample === parts[1])?.contentType ?? "text/plain";
        res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
        return res.end(text);
      }
      if (route === "normalize") {
        only("POST");
        const id = q("format");
        if (!id) throw new HttpError(400, `format is required: one of ${FORMATS.map((f) => f.id).join(", ")}`);
        const format = formatById(id);
        if (!format) throw new HttpError(400, `unknown format ${id}: one of ${FORMATS.map((f) => f.id).join(", ")}`);
        const asOf = q("asOf");
        if (asOf !== undefined && (!/(Z|[+-]\d{2}:\d{2})$/.test(asOf) || Number.isNaN(Date.parse(asOf)))) {
          throw new HttpError(400, "asOf must be an ISO date-time with Z or an offset");
        }
        const maxRaw = q("maxAgeHours");
        const maxAgeHours = maxRaw === undefined ? undefined : Number(maxRaw);
        if (maxAgeHours !== undefined && !(maxAgeHours > 0)) throw new HttpError(400, "maxAgeHours must be a number above 0");
        const body = await readBody(req);
        const name = q("sample");
        const text = name !== undefined ? sample(name) : body;
        if (text.trim() === "") throw new HttpError(400, "request body must be a vendor file (or use ?sample=<file>)");
        const result = normalize(format.parse(text), lookup, {
          ...(asOf ? { asOf: new Date(asOf).toISOString().replace(".000Z", "Z") } : {}),
          ...(maxAgeHours !== undefined ? { maxAgeHours } : {}),
        });
        return send(res, 200, result);
      }
      throw new HttpError(404, `no route ${url.pathname}`);
    } catch (e) {
      if (e instanceof FileFormatError) return send(res, 422, { error: `cannot read the file: ${e.message}` });
      if (e instanceof HttpError) return send(res, e.status, { error: e.message }, e.headers);
      console.error(e);
      return send(res, 500, { error: "internal error" });
    }
  };
}
