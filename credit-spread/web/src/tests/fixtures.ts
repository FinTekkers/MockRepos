// Shared test fixtures: the CoreWeave notes as the load returns them.
import type { CorporateBond, Treasury } from "$lib/curve/types";

export const CRWV: CorporateBond = {
  uuid: "0a231ac1-55dd-4005-8b0d-5f315daf033f",
  isin: "USU2069EAA83",
  name: "CoreWeave 9.25% Senior Notes due 2030",
  issuer: "CoreWeave, Inc.",
  coupon: 9.25,
  datedDate: "2025-05-27",
  maturityDate: "2030-06-01",
  faceValue: 1000,
};

/** A synthetic Treasury (test only). */
export function tsy(cusip: string, kind: Treasury["kind"], coupon: number, issueDate: string, maturityDate: string): Treasury {
  return { uuid: cusip, cusip, kind, coupon, issueDate, datedDate: issueDate, maturityDate };
}
