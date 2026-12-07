// 32nds, check digits and time zones, each against a hand or second
// computation (Python fractions / zoneinfo; see the README, Verification).
import { describe, expect, test } from "vitest";
import {
  ThirtySecondsError,
  decimalToThirtySeconds,
  thirtySecondsToDecimal,
  to256ths,
} from "../src/normalize/thirtyseconds.js";
import { createLookup, cusipCheckDigit, identifierProblem, isinCheckDigit } from "../src/normalize/identifiers.js";
import { TimeError, hoursBetween, isoToUtc, localToUtc } from "../src/normalize/time.js";
import { data } from "./helpers.js";

describe("32nds", () => {
  test("handle-ticks, + and eighths, worked by hand", () => {
    expect(thirtySecondsToDecimal("99-16")).toBe("99.5"); // 99 + 16/32
    expect(thirtySecondsToDecimal("99-16+")).toBe("99.515625"); // 99 + 16.5/32
    expect(thirtySecondsToDecimal("99-162")).toBe("99.5078125"); // 99 + 16.25/32
    expect(thirtySecondsToDecimal("99-164")).toBe("99.515625"); // 4/8 = +
    expect(thirtySecondsToDecimal("100-00")).toBe("100");
    expect(thirtySecondsToDecimal("99-317")).toBe("99.99609375"); // 25599/256: the 8-place case
    expect(thirtySecondsToDecimal(" 89-12 ")).toBe("89.375");
  });

  test("every 256th of a point converts exactly and round-trips", () => {
    for (let n = 0n; n < 256n; n++) {
      const ticks = (n / 8n).toString().padStart(2, "0");
      const e = n % 8n;
      const q = `99-${ticks}${e === 0n ? "" : e === 4n ? "+" : e}`;
      const dec = thirtySecondsToDecimal(q);
      expect(Number(dec)).toBe(99 + Number(n) / 256); // binary-exact for n/256
      expect(decimalToThirtySeconds(dec)).toBe(q);
    }
    expect(decimalToThirtySeconds("99.51")).toBeNull(); // not a whole 256th
  });

  test("malformed quotes are rejected, never guessed", () => {
    for (const q of ["99-32", "99-1", "99.5", "99-168", "-1-00", "99-16++", ""]) {
      expect(() => to256ths(q), q).toThrow(ThirtySecondsError);
    }
  });
});

describe("identifiers", () => {
  test("check digits against published identifiers (Apple, SPY) and the recorded Treasuries", () => {
    expect(cusipCheckDigit("03783310")).toBe(0); // 037833100
    expect(cusipCheckDigit("78462F10")).toBe(3); // 78462F103
    expect(isinCheckDigit("US037833100")).toBe(5); // US0378331005
    expect(isinCheckDigit("US78462F103")).toBe(0); // US78462F1030
    for (const s of data.identifiers.securities) {
      if (s.cusip) expect(identifierProblem("CUSIP", s.cusip), s.cusip).toBeNull();
      if (s.isin) {
        expect(identifierProblem("ISIN", s.isin), s.isin).toBeNull();
        expect(s.isin.slice(2, 11)).toBe(s.cusip);
      }
    }
  });

  test("bad check digits and shapes are named as such", () => {
    expect(identifierProblem("CUSIP", "91282CJN3")).toBe('CUSIP "91282CJN3" has check digit 3, expected 2');
    expect(identifierProblem("ISIN", "US0378331006")).toMatch(/expected 5/);
    expect(identifierProblem("CUSIP", "SPY")).toMatch(/not a CUSIP/);
  });

  test("lookup by CUSIP, ISIN or ticker finds one security; case and spaces are ignored", () => {
    const lookup = createLookup(data.identifiers);
    const names = [lookup("CUSIP", "91282CJN2"), lookup("ISIN", "us91282cjn20 "), lookup("TICKER", "SPY")].map((r) =>
      r.ok ? r.security.name : r.reason,
    );
    expect(names).toEqual(["T-note 4.375% 30 Nov 2028", "T-note 4.375% 30 Nov 2028", "SPDR S&P 500 ETF Trust"]);
    expect(lookup("TICKER", "QQQ")).toEqual({ ok: false, reason: "TICKER QQQ is not in data/identifiers.json" });
    expect(lookup("CUSIP", "SPY").ok).toBe(false);
  });
});

describe("time zones to UTC", () => {
  test("winter: New York −5, Tokyo +9 (crossing midnight), London +0", () => {
    expect(localToUtc("2026-12-04", "16:59:30", "America/New_York")).toBe("2026-12-04T21:59:30Z");
    expect(localToUtc("2026-12-05", "06:30:00", "Asia/Tokyo")).toBe("2026-12-04T21:30:00Z");
    expect(localToUtc("2026-12-04", "16:30", "Europe/London")).toBe("2026-12-04T16:30:00Z");
  });

  test("summer time: New York −4 on 30 Oct, London +1 on 23 Oct", () => {
    expect(localToUtc("2026-10-30", "16:00:00", "America/New_York")).toBe("2026-10-30T20:00:00Z");
    expect(localToUtc("2026-10-23", "16:30:00", "Europe/London")).toBe("2026-10-23T15:30:00Z");
    expect(localToUtc("2026-11-01", "02:30:00", "America/New_York")).toBe("2026-11-01T07:30:00Z"); // after the change
  });

  test("the repeated hour (1 Nov 2026, 01:00–02:00 New York) is two instants: rejected, not guessed", () => {
    expect(() => localToUtc("2026-11-01", "01:30:00", "America/New_York")).toThrow(/happens twice/);
  });

  test("a skipped hour, an unknown zone or a bad time is an error", () => {
    expect(() => localToUtc("2026-03-08", "02:30:00", "America/New_York")).toThrow(/does not exist/);
    expect(() => localToUtc("2026-12-04", "16:00:00", "Mars/Olympus")).toThrow(/unknown time zone/);
    expect(() => localToUtc("2026-12-04", "4pm", "UTC")).toThrow(TimeError);
  });

  test("ISO strings: an offset or Z as written; no offset is read in the file zone, or rejected", () => {
    expect(isoToUtc("2026-12-04T16:00:00-05:00", null)).toEqual({ utc: "2026-12-04T21:00:00Z", zone: "UTC-05:00" });
    expect(isoToUtc("2026-12-04T22:00:00Z", null)).toEqual({ utc: "2026-12-04T22:00:00Z", zone: "UTC" });
    expect(isoToUtc("2026-12-04T15:45:00", "America/New_York")).toEqual({ utc: "2026-12-04T20:45:00Z", zone: "America/New_York" });
    expect(() => isoToUtc("2026-12-04T15:45:00", null)).toThrow(/no UTC offset/);
    expect(hoursBetween("2026-12-02T22:00:00Z", "2026-12-04T22:00:00Z")).toBe(48);
  });
});
