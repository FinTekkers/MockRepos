// The sample loans in data/loans.json, validated through parseTerms (the
// same path POST /loans/quote uses). Extend here: load from a database or
// from ledger-models once it has a loan model.
import { readFileSync } from "node:fs";
import { LoanError } from "./errors.js";
import { parseTerms, type LoanTerms } from "./terms.js";

export const DEFAULT_LOANS_FILE = new URL("../data/loans.json", import.meta.url);

export function loadLoans(file: string | URL = DEFAULT_LOANS_FILE): LoanTerms[] {
  const doc = JSON.parse(readFileSync(file, "utf8")) as { loans?: unknown };
  if (!Array.isArray(doc.loans)) throw new Error(`${file}: expected { "loans": [...] }`);
  const seen = new Set<string>();
  return doc.loans.map((raw, i) => {
    let t: LoanTerms;
    try {
      t = parseTerms(raw, ""); // "" fails the id check: every entry needs an id
    } catch (e) {
      if (e instanceof LoanError) throw new Error(`${file}: loans[${i}]: ${e.message}`);
      throw e;
    }
    if (seen.has(t.id)) throw new Error(`${file}: duplicate loan id ${t.id}`);
    seen.add(t.id);
    return t;
  });
}
