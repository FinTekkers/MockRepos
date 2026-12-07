// A small OpenAPI 3.1 description of the API, served at GET /openapi.json.
// Hand-written; keep it in step with src/api.ts.
const money = { type: "string", pattern: "^-?\\d+\\.\\d{2}$", example: "1032.80" };
const date = { type: "string", format: "date", example: "2025-12-31" };
const rate = (example: string, description: string) => ({ type: "string", example, description });
const error = {
  description: "Bad input or not found",
  content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" } }, required: ["error"] } } },
};
const json = (schema: object) => ({ "application/json": { schema } });
const path = {
  sample: { type: "string", description: "Id of a sample from GET /samples (instead of navs)", example: "loss-then-recovery" },
  navs: {
    type: "array",
    minItems: 2,
    description: "Total fund NAV observations, dates strictly increasing, no capital flows. The first is the start.",
    items: { type: "object", required: ["date", "nav"], properties: { date, nav: { type: "string", example: "100000000.00" } } },
  },
};

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "fee-calculator (FinTekkers MockRepos starter)",
    version: "0.1.0",
    description: "Fund management and performance fees over a NAV path. Offline; sample paths are synthetic.",
  },
  servers: [{ url: "http://127.0.0.1:5213" }],
  paths: {
    "/samples": {
      get: { summary: "List the synthetic sample NAV paths", responses: { 200: { description: "Samples", content: json({ type: "object" }) } } },
    },
    "/samples/{id}": {
      get: {
        summary: "One sample's observations",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" }, example: "monthly-2y" }],
        responses: { 200: { description: "Sample", content: json({ type: "object" }) }, 404: error },
      },
    },
    "/fees/management": {
      post: {
        summary: "Management fee: daily accrual, or quarterly on average or ending AUM",
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["annualRate"],
            properties: {
              ...path,
              annualRate: rate("0.015", "Annual rate as a fraction: 0.015 = 1.5%"),
              method: { enum: ["daily", "quarterly"], default: "daily" },
              aum: { enum: ["average", "ending"], default: "average", description: "quarterly only" },
              dayCount: { enum: ["ACT_365_FIXED", "ACT_360"], default: "ACT_365_FIXED", description: "daily only" },
            },
          }),
        },
        responses: { 200: { description: "Daily rows and/or quarter rows, totalFee", content: json({ type: "object", properties: { totalFee: money } }) }, 400: error, 404: error },
      },
    },
    "/fees/performance": {
      post: {
        summary: "Performance fee with high-water mark, hurdle, catch-up and crystallisation",
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["rate"],
            properties: {
              ...path,
              rate: rate("0.20", "Performance fee rate: 0.20 = 20%"),
              crystallisation: { enum: ["monthly", "quarterly", "semiannual", "annual"], default: "annual" },
              hurdle: { type: "object", properties: { type: { enum: ["hard", "soft"] }, rate: rate("0.08", "Annual hurdle, simple ACT/365 over each period") } },
              catchUp: rate("1", "Soft hurdle only: share of profit above the hurdle paid to the manager until caught up (> rate, <= 1)"),
              highWaterMark: { type: "string", description: "Starting high-water mark (default: the first NAV)" },
            },
          }),
        },
        responses: { 200: { description: "Per-period fees, accruals, totals and notes", content: json({ type: "object", properties: { totalFee: money } }) }, 400: error, 404: error },
      },
    },
    "/openapi.json": { get: { summary: "This document", responses: { 200: { description: "OpenAPI 3.1" } } } },
  },
};
