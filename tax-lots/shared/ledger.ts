/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json). Only TransactionTypeProto is used: transactions in
 * data/transactions.json name their side as BUY or SELL, and the loader
 * checks the name against this enum (the same enum ledger-service stores).
 *
 * ledger-models also has TaxLotProto (open_date, open_quantity, price), the
 * shape a position's open lots take on the wire. This project keeps lots as
 * plain objects (src/lots.ts); map them to TaxLotProto if this moves to gRPC.
 *
 * Why require(): the package is CommonJS and its generated *_pb.js files
 * export through goog.object.extend, which ESM named imports cannot see.
 * Deep paths keep the package's index.js (which logs "Done" and loads the
 * gRPC services) out of the process. Same pattern as sigma-moves.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";

/** TransactionTypeProto values (fintekkers/models/transaction/transaction_type.proto). */
export const { TransactionTypeProto } = require(
  `${LM}/fintekkers/models/transaction/transaction_type_pb.js`
) as { TransactionTypeProto: Record<string, number> };
