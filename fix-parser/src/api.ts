// The REST API, on plain node:http (no framework). createApi returns a
// request listener, so the tests and src/server.ts serve the same thing.
// Same shape as loan-amortization/src/api.ts.
//
//   POST /parse            split a FIX message into fields; BodyLength and CheckSum computed
//   POST /validate         FIX 4.4 checks: framing, BodyLength, CheckSum, required tags, formats
//   POST /to-transaction   ExecutionReport fill -> TransactionProto (base64 + readable + mapping)
//   GET  /samples          the synthetic sample messages (data/samples.json)
//   GET  /samples/:name    one sample, with its message
//   GET  /openapi.json     OpenAPI 3.1 description
//
// POST bodies: the raw message as text/plain, or JSON { "message": "..." }
// or { "sample": "<name>" } to use a sample.
//
// Errors are JSON { "error": "..." }: 400 (unreadable body or message),
// 404 (no such route or sample), 405 (wrong method), 413 (body over 64 KB),
// 422 (to-transaction: valid JSON but not a convertible fill; includes the
// validation result when the message is invalid).
// Extend here: auth, batch endpoints (many messages per call), a FIX
// session (acceptor) instead of HTTP.
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { openapi } from "./openapi.js";
import { FixParseError, parseFix } from "./fix/parse.js";
import { validate } from "./fix/validate.js";
import { ConversionError, executionReportToTransaction } from "./fix/to-transaction.js";
import type { SampleFile } from "./samples.js";

const MAX_BODY = 64 * 1024;

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body, null, 2));
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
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
    if (size > MAX_BODY) throw new HttpError(413, "request body over 64 KB");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createApi(file: SampleFile): RequestListener {
  const byName = new Map(file.samples.map((s) => [s.name, s]));
  const sample = (name: string) => {
    const s = byName.get(name);
    if (!s) throw new HttpError(404, `no sample named ${name}`);
    return s;
  };

  /** The FIX text from a POST body: text/plain raw, or JSON { message } / { sample }. */
  async function messageFrom(req: IncomingMessage): Promise<string> {
    const text = await readBody(req);
    const type = String(req.headers["content-type"] ?? "");
    if (!type.includes("json")) {
      if (text.trim() === "")
        throw new HttpError(400, "request body must be a FIX message (text/plain) or JSON { message } / { sample }");
      return text;
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpError(400, "request body is not valid JSON");
    }
    const o = (body ?? {}) as Record<string, unknown>;
    if (typeof o.sample === "string") return sample(o.sample).message;
    if (typeof o.message === "string") return o.message;
    throw new HttpError(400, 'JSON body needs "message" (a FIX message) or "sample" (a sample name)');
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const method = req.method ?? "GET";
      const only = (allowed: string) => {
        if (method !== allowed) throw new HttpError(405, `use ${allowed}`, {}, { allow: allowed });
      };
      const route = parts.join("/");

      if (route === "openapi.json") {
        only("GET");
        return send(res, 200, openapi);
      }
      if (route === "samples") {
        only("GET");
        return send(res, 200, {
          synthetic: file.synthetic,
          label: file.label,
          samples: file.samples.map(({ name, description, expect }) => ({ name, description, expect })),
        });
      }
      if (parts.length === 2 && parts[0] === "samples") {
        only("GET");
        return send(res, 200, { synthetic: file.synthetic, ...sample(parts[1]) });
      }
      if (route === "parse") {
        only("POST");
        return send(res, 200, parseFix(await messageFrom(req)));
      }
      if (route === "validate") {
        only("POST");
        const parsed = parseFix(await messageFrom(req));
        return send(res, 200, { ...validate(parsed), bodyLength: parsed.bodyLength, checksum: parsed.checksum });
      }
      if (route === "to-transaction") {
        only("POST");
        return send(res, 200, executionReportToTransaction(parseFix(await messageFrom(req))));
      }
      throw new HttpError(404, `no route ${url.pathname}`);
    } catch (e) {
      if (e instanceof FixParseError) return send(res, 400, { error: `cannot parse the message: ${e.message}` });
      if (e instanceof ConversionError) {
        return send(res, 422, { error: e.message, ...(e.validation ? { validation: e.validation } : {}) });
      }
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...e.extra }, e.headers);
      console.error(e);
      return send(res, 500, { error: "internal error" });
    }
  };
}
