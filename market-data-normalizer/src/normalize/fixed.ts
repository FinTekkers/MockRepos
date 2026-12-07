/**
 * Vendor C (SYNTHETIC format): a fixed-width file of Treasury mid prices in
 * 32nds, from a London desk. Columns are 1-based and inclusive:
 *
 *   H record  1 "H" | 2–9 file date YYYYMMDD | 10–15 file time HHMMSS
 *             | 16–47 IANA time zone, left-justified | 48– free text
 *   D record  1 "D" | 2–10 CUSIP | 11–20 mid in 32nds, right-justified
 *             (99-16, 99-16+, 99-162) | 21–28 quote date YYYYMMDD
 *             | 29–34 quote time HHMMSS
 *   T record  1 "T" | 2–7 number of D records, zero-padded
 *
 * All times are local in the header's zone; the header's date and time are
 * the file's as-of. The mid becomes the PriceProto price (percent of par);
 * there is no bid or ask in this format, and none is made up.
 *
 * Extend here: bid/ask columns in 32nds, a when-issued flag, more than one
 * H/T block per file.
 */
import { thirtySecondsToDecimal } from "./thirtyseconds.js";
import { localToUtc } from "./time.js";
import { FileFormatError, type ParsedFile, type ParsedRow } from "./types.js";
import { RowError } from "./values.js";

const col = (s: string, from: number, to?: number) => s.slice(from - 1, to).trim();
const ymd = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);
const hms = (s: string) => (/^\d{6}$/.test(s) ? `${s.slice(0, 2)}:${s.slice(2, 4)}:${s.slice(4, 6)}` : null);

export function parseFixed(text: string): ParsedFile {
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((l) => l.trim() !== "");
  const head = first >= 0 ? lines[first] : "";
  if (!head.startsWith("H")) throw new FileFormatError("the first record must be the H (header) record");
  const fileDate = ymd(col(head, 2, 9));
  const fileTime = hms(col(head, 10, 15));
  const zone = col(head, 16, 47);
  if (!fileDate || !fileTime || !zone) throw new FileFormatError("the H record needs a date (2–9), a time (10–15) and a time zone (16–47)");
  let asOf: string;
  try {
    asOf = localToUtc(fileDate, fileTime, zone);
  } catch (e) {
    throw new FileFormatError(`H record: ${(e as Error).message}`);
  }
  const synthetic = /synthetic/i.test(col(head, 48));

  const rows: ParsedRow[] = [];
  const problems: string[] = [];
  let trailer: number | null = null;
  let details = 0;
  lines.forEach((rawLine, i) => {
    const line = i + 1;
    if (i <= first || rawLine.trim() === "") return;
    const raw = rawLine.replace(/\s+$/, "");
    const type = raw[0];
    if (type === "T") {
      trailer = /^\d{6}$/.test(col(raw, 2, 7)) ? Number(col(raw, 2, 7)) : NaN;
      return;
    }
    if (type !== "D") {
      rows.push({ line, raw, ok: false, error: `record type "${type}" is not H, D or T` });
      return;
    }
    details++;
    try {
      const cusip = col(raw, 2, 10);
      const mid32 = col(raw, 11, 20);
      const date = ymd(col(raw, 21, 28));
      const time = hms(col(raw, 29, 34));
      if (!date || !time) throw new RowError("quote date (21–28) and time (29–34) must be YYYYMMDD and HHMMSS");
      if (mid32 === "") throw new RowError("no mid (11–20)");
      const mid = thirtySecondsToDecimal(mid32);
      rows.push({
        line,
        raw,
        ok: true,
        quote: {
          idType: "CUSIP",
          id: cusip,
          price: { value: mid, field: "mid", given: `${mid32} (32nds)` },
          timeUtc: localToUtc(date, time, zone),
          sourceTime: { local: `${date} ${time}`, zone },
          unused: [],
        },
      });
    } catch (e) {
      rows.push({ line, raw, ok: false, error: (e as Error).message });
    }
  });
  if (trailer === null) problems.push("no T (trailer) record: the file may be cut short");
  else if (trailer !== details) problems.push(`the T record says ${trailer} D records, the file has ${details}`);
  return { format: "vendor-c-fixed", asOf, synthetic, rows, problems };
}
