// data/loans.json and the terms validator.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { loadLoans } from "../src/loans.js";
import { parseTerms } from "../src/terms.js";
import { loans } from "./helpers.js";

describe("data/loans.json", () => {
  test("has the four sample loans", () => {
    expect(loans.map((l) => [l.id, l.kind, l.amortization, l.dayCount])).toEqual([
      ["mortgage-30y-fixed", "mortgage", "level", "THIRTY_360_US"],
      ["mortgage-15y-fixed", "mortgage", "level", "THIRTY_360_US"],
      ["personal-5y", "private", "level", "ACT_365_FIXED"],
      ["bridge-3y-balloon", "private", "interest-only", "ACT_360"],
    ]);
  });
  test("a bad file names the entry", () => {
    const dir = mkdtempSync(join(tmpdir(), "loans-"));
    const file = join(dir, "loans.json");
    writeFileSync(file, JSON.stringify({ loans: [{ id: "x", principal: -1, annualRate: 0, termPeriods: 1, fundingDate: "2026-01-01" }] }));
    expect(() => loadLoans(file)).toThrow(/loans\[0\]: principal must be greater than 0/);
    writeFileSync(file, JSON.stringify({ loans: [{ principal: 1, annualRate: 0, termPeriods: 1, fundingDate: "2026-01-01" }] }));
    expect(() => loadLoans(file)).toThrow(/loans\[0\]: id must be/);
    rmSync(dir, { recursive: true });
  });
});

describe("parseTerms", () => {
  const base = { principal: "1000", annualRate: "0.05", termPeriods: 12, fundingDate: "2026-01-10" };
  test("defaults: private, monthly, level, ACT/365, first payment one period after funding", () => {
    const t = parseTerms(base);
    expect([t.kind, t.frequency, t.amortization, t.dayCount, t.firstPaymentDate.toISODate()]).toEqual([
      "private", "monthly", "level", "ACT_365_FIXED", "2026-02-10",
    ]);
    expect(parseTerms({ ...base, frequency: "quarterly" }).firstPaymentDate.toISODate()).toBe("2026-04-10");
    expect(parseTerms({ ...base, kind: "mortgage" }).dayCount).toBe("THIRTY_360_US");
  });
  test.each([
    [{ ...base, principal: "0" }, /principal must be greater than 0/],
    [{ ...base, principal: "abc" }, /principal is not a number/],
    [{ ...base, annualRate: undefined }, /annualRate is required/],
    [{ ...base, annualRate: "1.5" }, /annualRate must be at most 1/],
    [{ ...base, termPeriods: 0 }, /termPeriods must be a whole number/],
    [{ ...base, termPeriods: 12.5 }, /termPeriods must be a whole number/],
    [{ ...base, fundingDate: "2026-02-30" }, /fundingDate is not a real date/],
    [{ ...base, firstPaymentDate: "2026-01-10" }, /firstPaymentDate must be after fundingDate/],
    [{ ...base, kind: "auto" }, /kind must be one of/],
    [{ ...base, dayCount: "ACT_ACT_ICMA" }, /dayCount must be one of/],
    [{ ...base, kind: "mortgage", amortization: "interest-only" }, /monthly and level-payment/],
    [{ ...base, prepaymentFee: [{ withinMonths: 24, rate: "0.01" }, { withinMonths: 12, rate: "0.02" }] }, /increasing/],
    [[], /JSON object/],
  ])("rejects %j", (raw, msg) => {
    expect(() => parseTerms(raw)).toThrow(msg);
  });
});
