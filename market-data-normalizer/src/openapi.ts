// A small OpenAPI 3.1 description of the API, served at GET /openapi.json.
// Hand-written; keep it in step with src/api.ts.
const error = (description: string) => ({
  description,
  content: {
    "application/json": {
      schema: { type: "object", properties: { error: { type: "string" } }, required: ["error"] },
    },
  },
});
const json = (schema: object) => ({ "application/json": { schema } });
const str = { type: "string" };
const strOrNull = { type: ["string", "null"] };

const priceSummary = {
  type: "object",
  description: "The PriceProto decoded back into readable fields",
  properties: {
    objectType: str,
    security: {
      type: "object",
      properties: {
        uuid: strOrNull,
        identifiers: { type: "array", items: { type: "object", properties: { type: str, value: str } } },
      },
    },
    asOf: { type: "object", properties: { timestamp: str, timeZone: str } },
    price: strOrNull,
    bid: strOrNull,
    ask: strOrNull,
    priceType: str,
    priceSource: str,
    priceKind: str,
  },
};

const row = {
  oneOf: [
    {
      type: "object",
      properties: {
        line: { type: "integer" },
        status: { const: "normalized" },
        identifier: { type: "object", properties: { type: str, value: str } },
        security: { type: "object", properties: { name: str, fintekkersUuid: strOrNull } },
        sourceTime: { type: "object", properties: { local: str, zone: str } },
        price: priceSummary,
        proto: { type: "string", contentEncoding: "base64", description: "PriceProto (ledger-models 1.1.77), binary" },
        flags: { type: "array", items: { type: "object", properties: { code: { enum: ["stale", "afterAsOf"] }, message: str } } },
        converted: { type: "array", items: { type: "object", properties: { field: str, sent: str, stored: str } } },
        unused: { type: "array", items: { type: "object", properties: { field: str, value: str, reason: str } } },
        notSet: { type: "array", items: { type: "object", properties: { field: str, reason: str } } },
      },
    },
    {
      type: "object",
      properties: {
        line: { type: "integer" },
        status: { const: "unmapped" },
        identifier: { type: "object", properties: { type: str, value: str } },
        reason: str,
        values: { type: "object" },
        raw: str,
      },
    },
    { type: "object", properties: { line: { type: "integer" }, status: { const: "rejected" }, error: str, raw: str } },
  ],
};

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "FinTekkers market-data-normalizer (starter)",
    version: "0.1.0",
    description:
      "Vendor quote files (three synthetic formats) -> FinTekkers PriceProto: exact 32nds, identifier mapping, UTC timestamps, stale flags. Offline, loopback only. The formats and samples are synthetic.",
  },
  servers: [{ url: "http://127.0.0.1:5203" }],
  paths: {
    "/normalize": {
      post: {
        summary: "Normalise a vendor file to PriceProtos, reporting every row (normalized, unmapped or rejected)",
        parameters: [
          { name: "format", in: "query", required: true, schema: { enum: ["vendor-a-csv", "vendor-b-json", "vendor-c-fixed"] } },
          { name: "asOf", in: "query", schema: { type: "string", format: "date-time" }, description: "Overrides the file's as-of" },
          { name: "maxAgeHours", in: "query", schema: { type: "number", default: 24 } },
          { name: "sample", in: "query", schema: str, description: "A file from GET /samples, instead of the body" },
        ],
        requestBody: {
          description: "The vendor file, raw",
          content: { "text/csv": { schema: str }, "application/json": { schema: str }, "text/plain": { schema: str } },
        },
        responses: {
          200: {
            description: "One result row per input row, in file order",
            content: json({
              type: "object",
              properties: {
                format: str,
                synthetic: { type: "boolean" },
                asOf: strOrNull,
                asOfFrom: { enum: ["request", "file", "none"] },
                maxAgeHours: { type: "number" },
                summary: {
                  type: "object",
                  properties: Object.fromEntries(["rows", "normalized", "unmapped", "rejected", "stale"].map((k) => [k, { type: "integer" }])),
                },
                problems: { type: "array", items: str },
                rows: { type: "array", items: row },
              },
            }),
          },
          400: error("Missing or unknown format, bad asOf or maxAgeHours, or an empty body"),
          404: error("No such sample"),
          413: error("Body over 1 MB"),
          422: error("The file cannot be read as that format (no header, not JSON, no H record...)"),
        },
      },
    },
    "/formats": {
      get: {
        summary: "The three input formats: layout, field mapping, sample file",
        responses: { 200: { description: "Formats", content: json({ type: "object", properties: { formats: { type: "array" } } }) } },
      },
    },
    "/samples": {
      get: { summary: "The synthetic sample files", responses: { 200: { description: "Sample list" } } },
    },
    "/samples/{file}": {
      get: {
        summary: "One sample file, raw",
        parameters: [{ name: "file", in: "path", required: true, schema: str }],
        responses: { 200: { description: "The file" }, 404: error("No such sample") },
      },
    },
    "/openapi.json": { get: { summary: "This document", responses: { 200: { description: "OpenAPI 3.1" } } } },
  },
};
