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

const messageBody = {
  required: true,
  description:
    "A FIX message, SOH- or '|'-delimited: raw as text/plain, or JSON { message } or { sample } (a name from GET /samples).",
  content: {
    "text/plain": { schema: { type: "string" }, example: "8=FIX.4.4|9=...|35=D|...|10=123|" },
    "application/json": {
      schema: {
        oneOf: [
          { type: "object", required: ["message"], properties: { message: { type: "string" } } },
          { type: "object", required: ["sample"], properties: { sample: { type: "string" } } },
        ],
      },
      example: { sample: "execution-report-partial-fill" },
    },
  },
};

const field = {
  type: "object",
  properties: { tag: { type: "integer" }, value: { type: "string" }, name: { type: "string" } },
  required: ["tag", "value"],
};
const lengths = {
  bodyLength: {
    type: "object",
    properties: { declared: { type: ["integer", "null"] }, computed: { type: ["integer", "null"] } },
  },
  checksum: {
    type: "object",
    properties: { declared: { type: ["string", "null"] }, computed: { type: ["string", "null"] } },
  },
};
const parsed = {
  type: "object",
  properties: {
    delimiter: { enum: ["SOH", "|"] },
    fields: { type: "array", items: field },
    trailingDelimiter: { type: "boolean" },
    beginString: { type: ["string", "null"] },
    msgType: { type: ["string", "null"] },
    msgTypeName: { type: ["string", "null"] },
    ...lengths,
  },
};
const issue = {
  type: "object",
  properties: { code: { type: "string" }, tag: { type: "integer" }, message: { type: "string" } },
  required: ["code", "message"],
};
const validation = {
  type: "object",
  properties: {
    valid: { type: "boolean" },
    msgType: { type: ["string", "null"] },
    msgTypeName: { type: ["string", "null"] },
    errors: { type: "array", items: issue },
    warnings: { type: "array", items: issue },
    ...lengths,
  },
};
const conversion = {
  type: "object",
  properties: {
    transaction: { type: "object", description: "The TransactionProto decoded back into readable fields" },
    proto: {
      type: "string",
      contentEncoding: "base64",
      description: "TransactionProto (ledger-models 1.1.77), binary",
    },
    mapped: { type: "array", items: { type: "object" }, description: "Tags used, and the field each set" },
    unmapped: { type: "array", items: { type: "object" }, description: "Tags not used, each with the reason" },
    notSet: {
      type: "array",
      items: { type: "object" },
      description: "TransactionProto fields left unset, each with the reason",
    },
  },
};

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "fix-parser (FinTekkers MockRepos starter)",
    version: "0.1.0",
    description:
      "FIX 4.4 tag=value parsing and validation, and ExecutionReport fill -> TransactionProto. Offline, loopback only. The samples are synthetic.",
  },
  servers: [{ url: "http://127.0.0.1:5193" }],
  paths: {
    "/parse": {
      post: {
        summary: "Split a FIX message into fields; BodyLength and CheckSum computed",
        requestBody: messageBody,
        responses: { 200: { description: "Parsed", content: json(parsed) }, 400: error("Unreadable message or body") },
      },
    },
    "/validate": {
      post: {
        summary: "Validate as FIX 4.4 (NewOrderSingle D, ExecutionReport 8, OrderCancelRequest F)",
        requestBody: messageBody,
        responses: {
          200: { description: "The result (valid or not)", content: json(validation) },
          400: error("Unreadable message or body"),
        },
      },
    },
    "/to-transaction": {
      post: {
        summary: "Convert an ExecutionReport fill (ExecType F, Side 1 or 2) into a TransactionProto",
        requestBody: messageBody,
        responses: {
          200: { description: "Converted", content: json(conversion) },
          400: error("Unreadable message or body"),
          422: error("Invalid, or not a convertible fill (includes `validation` when invalid)"),
        },
      },
    },
    "/samples": {
      get: {
        summary: "The synthetic sample messages",
        responses: { 200: { description: "Names, descriptions, expectations" } },
      },
    },
    "/samples/{name}": {
      get: {
        summary: "One sample, with its message",
        parameters: [{ name: "name", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "The sample" }, 404: error("No such sample") },
      },
    },
    "/openapi.json": { get: { summary: "This document", responses: { 200: { description: "OpenAPI 3.1" } } } },
  },
};
