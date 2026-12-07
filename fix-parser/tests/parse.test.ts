// Parsing, BodyLength and CheckSum. The expected lengths and checksums come
// from outside this code: a published FIX example, a message counted by
// hand, and (for the samples) a Python check recorded in the README.
import { describe, expect, test } from "vitest";
import { FixParseError, SOH, buildFix, parseFix } from "../src/fix/parse.js";
import { sample } from "./helpers.js";

describe("BodyLength and CheckSum", () => {
  test("the widely published FIX 4.2 Logon example: BodyLength 65, CheckSum 062", () => {
    const m = parseFix("8=FIX.4.2|9=65|35=A|49=SERVER|56=CLIENT|34=177|52=20090107-18:15:16|98=0|108=30|10=062|");
    expect(m.bodyLength).toEqual({ declared: 65, computed: 65 });
    expect(m.checksum).toEqual({ declared: "062", computed: "062" });
  });

  test("a heartbeat counted by hand: body '35=0<SOH>' is 5 bytes; bytes sum to 931, 931 mod 256 = 163", () => {
    // 8=FIX.4.4<SOH> = 56+61+70+73+88+46+52+46+52+1 = 545
    // 9=5<SOH>       = 57+61+53+1                   = 172
    // 35=0<SOH>      = 51+53+61+48+1                = 214
    expect(buildFix([[35, "0"]])).toBe("8=FIX.4.4|9=5|35=0|10=163|");
  });

  test("SOH and '|' give the same fields, BodyLength and CheckSum", () => {
    const pipe = sample("new-order-single-limit").message;
    const a = parseFix(pipe);
    const b = parseFix(pipe.replaceAll("|", SOH));
    expect(a.delimiter).toBe("|");
    expect(b.delimiter).toBe("SOH");
    expect(b.fields).toEqual(a.fields);
    expect(b.bodyLength).toEqual(a.bodyLength);
    expect(b.checksum).toEqual(a.checksum);
  });

  test("counts UTF-8 bytes, not characters", () => {
    const ascii = parseFix(
      buildFix([
        [35, "0"],
        [58, "e"],
      ]),
    );
    const accented = parseFix(
      buildFix([
        [35, "0"],
        [58, "é"],
      ]),
    );
    expect(accented.bodyLength.computed! - ascii.bodyLength.computed!).toBe(1);
    expect(accented.bodyLength).toMatchObject({ declared: accented.bodyLength.computed });
  });

  test("computed values are null when 9 or 10 is missing", () => {
    expect(parseFix("8=FIX.4.4|35=0|10=000|").bodyLength.computed).toBeNull();
    expect(parseFix("8=FIX.4.4|9=5|35=0|").checksum).toEqual({ declared: null, computed: null });
  });
});

describe("fields", () => {
  test("splits tag=value in order, names known tags, and reads the header", () => {
    const m = parseFix(sample("order-cancel-request").message);
    expect(m.fields.slice(0, 4)).toEqual([
      { tag: 8, value: "FIX.4.4", name: "BeginString" },
      { tag: 9, value: "172", name: "BodyLength" },
      { tag: 35, value: "F", name: "MsgType" },
      { tag: 49, value: "SYNTH-BROKER", name: "SenderCompID" },
    ]);
    expect(m).toMatchObject({
      beginString: "FIX.4.4",
      msgType: "F",
      msgTypeName: "OrderCancelRequest",
      trailingDelimiter: true,
    });
  });

  test("keeps '=' inside a value, leaves unknown tags unnamed, and tolerates a final newline", () => {
    const m = parseFix("8=FIX.4.4|9=5|35=0|58=a=b|9999=x|10=000|\n");
    expect(m.fields.find((f) => f.tag === 58)?.value).toBe("a=b");
    expect(m.fields.find((f) => f.tag === 9999)).toEqual({ tag: 9999, value: "x" });
    expect(m.trailingDelimiter).toBe(true);
    expect(parseFix("8=FIX.4.4|35=0|10=000").trailingDelimiter).toBe(false);
  });

  test("throws FixParseError for text that is not tag=value fields", () => {
    const cases: [string, RegExp][] = [
      ["", /non-empty string/],
      ["8=FIX.4.4", /no field delimiter/],
      ["8=FIX.4.4|garbage|10=000|", /field 2 .* has no '='/],
      ["8=FIX.4.4|abc=1|", /tag "abc" is not a positive integer/],
      ["8=FIX.4.4|035=D|", /tag "035"/],
    ];
    for (const [text, msg] of cases) {
      expect(() => parseFix(text), text).toThrow(FixParseError);
      expect(() => parseFix(text), text).toThrow(msg);
    }
  });

  test("rejects a non-string", () => {
    expect(() => parseFix(42)).toThrow(FixParseError);
  });
});
