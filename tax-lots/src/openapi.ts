// A small OpenAPI 3.1 description of the API, served at GET /openapi.json.
// Hand-written; keep it in step with src/api.ts.
const method = { name: "method", in: "query", schema: { enum: ["FIFO", "LIFO", "HIFO", "SPECIFIC", "AVERAGE"], default: "FIFO" }, description: "Lot-relief method (case-insensitive). SPECIFIC uses each sale's lots and falls back to FIFO for sales that name none." };
const money = { type: "string", pattern: "^-?\\d+\\.\\d{2}$" };
const error = { description: "Bad input or not found", content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" } }, required: ["error"] } } } };
const ok = (description: string) => ({ description, content: { "application/json": { schema: { type: "object" } } } });

export const openapi = {
  openapi: "3.1.0",
  info: { title: "tax-lots (FinTekkers MockRepos starter)", version: "0.1.0", description: "Tax-lot relief, realized and unrealized gains, wash-sale flags over a synthetic set of trades. Amounts are decimal strings." },
  servers: [{ url: "http://127.0.0.1:5190" }],
  paths: {
    "/transactions": { get: { summary: "The synthetic trades", responses: { 200: ok("Transactions") } } },
    "/lots": {
      get: {
        summary: "Open lots with cost and unrealized gain",
        parameters: [
          method,
          { name: "asOf", in: "query", schema: { type: "string", format: "date" }, description: "Replay trades up to this date; also decides short vs long term. Default: the marks date." },
          { name: "price", in: "query", schema: { type: "string", example: "AAPL:240" }, description: "TICKER:PRICE, repeatable or comma-separated; overrides the synthetic marks." },
        ],
        responses: { 200: ok("Open lots, per-ticker and overall totals"), 400: error },
      },
    },
    "/realized": {
      get: {
        summary: "Realized gains, short vs long term, with wash-sale flags",
        parameters: [method, { name: "year", in: "query", schema: { type: "integer", example: 2025 }, description: "Sales in this calendar year (default: all)" }],
        responses: { 200: ok("Realized pieces and totals"), 400: error },
      },
    },
    "/simulate-sale": {
      post: {
        summary: "What-if sale (nothing is saved), compared across methods",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ticker", "quantity", "price", "date"],
                properties: {
                  ticker: { type: "string", example: "AAPL" },
                  quantity: { type: "string", example: "30" },
                  price: { ...money, example: "240.00" },
                  date: { type: "string", format: "date", example: "2026-12-07" },
                  fees: money,
                  method: method.schema,
                  lots: { type: "array", items: { type: "object", required: ["lot", "quantity"], properties: { lot: { type: "string" }, quantity: { type: "string" } } } },
                },
              },
            },
          },
        },
        responses: { 200: ok("Realized pieces, totals and a per-method comparison"), 400: error, 413: error },
      },
    },
  },
};
