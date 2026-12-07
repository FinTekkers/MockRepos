// A small OpenAPI 3.1 description of the API, served at GET /openapi.json.
// Hand-written; keep it in step with src/api.ts.
const money = { type: "string", pattern: "^-?\\d+\\.\\d{2}$", example: "2462.87" };
const date = { type: "string", format: "date", example: "2026-12-15" };
const error = {
  description: "Bad input or not found",
  content: {
    "application/json": {
      schema: { type: "object", properties: { error: { type: "string" } }, required: ["error"] },
    },
  },
};
const json = (schema: object) => ({ "application/json": { schema } });
const loanId = { name: "id", in: "path", required: true, schema: { type: "string" }, example: "mortgage-30y-fixed" };
const extraParams = [
  { name: "extra", in: "query", schema: money, description: "Extra principal paid with every payment" },
  { name: "lump", in: "query", schema: money, description: "One-off extra principal (needs lumpAt)" },
  { name: "lumpAt", in: "query", schema: { type: "integer", minimum: 1 }, description: "Payment number the lump is paid with" },
];

const terms = {
  type: "object",
  required: ["principal", "annualRate", "termPeriods", "fundingDate"],
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    kind: { enum: ["mortgage", "private"], default: "private" },
    principal: { type: "string", example: "400000.00" },
    annualRate: { type: "string", description: "Annual rate as a fraction: 0.0625 = 6.25%", example: "0.0625" },
    frequency: { enum: ["monthly", "quarterly"], default: "monthly" },
    termPeriods: { type: "integer", minimum: 1, maximum: 1200, example: 360 },
    fundingDate: date,
    firstPaymentDate: { ...date, description: "Default: one period after fundingDate" },
    amortization: { enum: ["level", "interest-only"], default: "level" },
    dayCount: {
      enum: ["THIRTY_360_US", "ACT_360", "ACT_365_FIXED"],
      description: "Default THIRTY_360_US for mortgages, ACT_365_FIXED for private loans",
    },
    prepaymentFee: {
      type: "array",
      items: {
        type: "object",
        properties: { withinMonths: { type: "integer" }, rate: { type: "string", example: "0.02" } },
      },
    },
    extra: { ...money, description: "Quote only: extra principal with every payment" },
    lump: { ...money, description: "Quote only: one-off extra principal" },
    lumpAt: { type: "integer", description: "Quote only: payment number for lump" },
  },
};

const row = {
  type: "object",
  properties: {
    n: { type: "integer" },
    date,
    payment: money,
    interest: money,
    principal: money,
    extra: money,
    balance: money,
  },
};
const schedule = {
  type: "object",
  properties: {
    loan: terms,
    payment: money,
    maturityDate: date,
    rows: { type: "array", items: row },
    totals: { type: "object", properties: { payments: money, interest: money, principal: money } },
    comparison: {
      type: "object",
      description: "Only with extra principal",
      properties: {
        scheduledPayments: { type: "integer" },
        actualPayments: { type: "integer" },
        periodsSaved: { type: "integer" },
        payoffDate: date,
        scheduledInterest: money,
        totalInterest: money,
        interestSaved: money,
      },
    },
  },
};

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "FinTekkers loan amortization (starter)",
    version: "0.1.0",
    description:
      "Mortgage and private-loan schedules and payoff quotes. Amounts are decimal strings rounded to cents; dates are YYYY-MM-DD.",
  },
  servers: [{ url: "http://127.0.0.1:5181" }],
  paths: {
    "/loans": {
      get: { summary: "List the sample loans", responses: { 200: { description: "Loans", content: json({ type: "object" }) } } },
    },
    "/loans/{id}": {
      get: {
        summary: "One loan's terms and scheduled payment",
        parameters: [loanId],
        responses: { 200: { description: "Loan", content: json(terms) }, 404: error },
      },
    },
    "/loans/{id}/schedule": {
      get: {
        summary: "Amortization schedule, optionally with extra principal",
        parameters: [loanId, ...extraParams],
        responses: { 200: { description: "Schedule", content: json(schedule) }, 400: error, 404: error },
      },
    },
    "/loans/{id}/payoff": {
      get: {
        summary: "Payoff quote for a date",
        parameters: [
          loanId,
          { name: "date", in: "query", required: true, schema: date },
          { name: "goodThrough", in: "query", schema: date, description: "Quote also the amount good through this date" },
        ],
        responses: {
          200: {
            description: "Breakdown: principal + accrued interest + prepayment fee = total; perDiem; goodThrough",
            content: json({ type: "object" }),
          },
          400: error,
          404: error,
        },
      },
    },
    "/loans/quote": {
      post: {
        summary: "Schedule for ad-hoc loan terms",
        requestBody: { required: true, content: json(terms) },
        responses: { 200: { description: "Schedule", content: json(schedule) }, 400: error },
      },
    },
    "/openapi.json": { get: { summary: "This document", responses: { 200: { description: "OpenAPI 3.1" } } } },
  },
};
