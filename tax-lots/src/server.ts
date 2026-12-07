// `npm run dev` / `npm start` runs this (through scripts/dev.mjs, with the
// offline guard preloaded). Binds 127.0.0.1 only.
//
//   PORT               default 5190
//   TRANSACTIONS_FILE  default data/transactions.json
import { createServer } from "node:http";
import { createApi } from "./api.js";
import { loadBook } from "./transactions.js";

const port = Number(process.env.PORT ?? 5190);
const book = loadBook(process.env.TRANSACTIONS_FILE ?? undefined);
const server = createServer(createApi(book));
server.listen(port, "127.0.0.1", () => {
  console.log(`tax-lots: ${book.transactions.length} synthetic transactions, http://127.0.0.1:${port}/lots (OpenAPI at /openapi.json)`);
});
const stop = () => server.close(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
