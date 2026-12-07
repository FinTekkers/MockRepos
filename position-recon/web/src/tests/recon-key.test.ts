// The matching key ($lib/recon/key.ts): CUSIP first, a US ISIN mapped to
// its CUSIP, the security uuid as the fallback.
import { describe, expect, test } from "vitest";
import { cusipToIsin, isinToCusip, keyOf } from "$lib/recon/key";

describe("ISIN ↔ CUSIP", () => {
  test("known US Treasury ISINs", () => {
    // Apple's ISIN is the textbook example of the check digit.
    expect(cusipToIsin("037833100")).toBe("US0378331005");
    expect(cusipToIsin("912828Z78")).toBe("US912828Z781");
    expect(isinToCusip("US912828Z781")).toBe("912828Z78");
  });

  test("a bad check digit, a non-US ISIN or junk is not a CUSIP", () => {
    expect(isinToCusip("US912828Z782")).toBeNull();
    expect(isinToCusip("GB00B03MLX29")).toBeNull();
    expect(isinToCusip("912828Z78")).toBeNull();
  });
});

describe("keyOf", () => {
  const ref = (identifierType: string | null, identifierValue: string | null, securityId: string | null = null) => ({
    identifierType,
    identifierValue,
    securityId,
  });

  test("CUSIP is the key, upper-cased and trimmed", () => {
    expect(keyOf(ref("CUSIP", " 912797vj3 "))).toEqual({ key: "CUSIP 912797VJ3", source: "CUSIP" });
  });

  test("a US ISIN keys to the same CUSIP, so a custodian reporting ISINs still matches", () => {
    expect(keyOf(ref("ISIN", cusipToIsin("912797VJ3")))).toEqual({
      key: "CUSIP 912797VJ3",
      source: "ISIN",
    });
    expect(keyOf(ref("ISIN", "GB00B03MLX29"))).toEqual({ key: "ISIN GB00B03MLX29", source: "ISIN" });
  });

  test("no CUSIP or ISIN: the security uuid", () => {
    const uuid = "c24bb834-ff51-417a-afde-04d8565b6156";
    expect(keyOf(ref("CASH", "USD", uuid))).toEqual({ key: `SECURITY_ID ${uuid}`, source: "SECURITY_ID" });
    expect(keyOf(ref("CASH", "USD"))).toEqual({ key: "CASH USD", source: "NONE" });
    expect(keyOf(ref(null, null))).toEqual({ key: "UNKNOWN", source: "NONE" });
  });
});
