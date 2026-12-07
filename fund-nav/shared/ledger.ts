/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json, the same version as the other MockRepos folders). This
 * starter has no gRPC: it only decodes the recorded PriceProto messages in
 * data/prices/*.jsonl (base64 in each line's "proto" field) and reads their
 * price and as-of date. The server load (web/src/lib/server/fund.ts) takes
 * every close from the decoded proto, not from the readable copy next to it.
 *
 * Why require(): the package is CommonJS, and its generated *_pb.js files
 * export through goog.object.extend, which Node's ESM named-import
 * detection cannot see. createRequire works the same under vitest and Vite
 * SSR. Deep paths keep the package's index.js (which logs "Done") and its
 * gRPC services out of the process. Same pattern as portfolio-performance.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";

export const { PriceProto } = require(
  `${LM}/fintekkers/models/price/price_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js");
export const { decodeDecimal, toCanonicalString } = require(
  `${LM}/wrappers/models/utils/decimal.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/decimal.js");

/** A recorded close decoded from its PriceProto: the UTC date and the price as a decimal string. */
export interface DecodedClose {
  date: string;
  price: string;
}

/** Decodes one base64 PriceProto into its as-of date (YYYY-MM-DD, UTC) and price. */
export function decodeClose(base64: string): DecodedClose {
  const p = PriceProto.deserializeBinary(Buffer.from(base64, "base64"));
  const seconds = p.getAsOf()?.getTimestamp()?.getSeconds();
  if (seconds === undefined) throw new Error("PriceProto has no as_of");
  const price = p.getPrice();
  if (!price) throw new Error("PriceProto has no price");
  return {
    date: new Date(seconds * 1000).toISOString().slice(0, 10),
    price: toCanonicalString(decodeDecimal(price)),
  };
}
