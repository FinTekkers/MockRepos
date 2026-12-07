import { loadLoans } from "../src/loans.js";
import { Dec } from "../src/money.js";
import { parseTerms, type LoanTerms } from "../src/terms.js";

export const loans = loadLoans();
export const loan = (id: string): LoanTerms => {
  const l = loans.find((x) => x.id === id);
  if (!l) throw new Error(`no sample loan ${id}`);
  return l;
};
export const terms = (raw: Record<string, unknown>) => parseTerms(raw);
export const sum = (xs: string[]) => xs.reduce((a, b) => a.plus(b), new Dec(0)).toFixed(2);
