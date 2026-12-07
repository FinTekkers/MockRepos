// `npm run dev` / `npm start` runs this (through scripts/dev.mjs, with the
// offline guard preloaded). Binds 127.0.0.1 only.
//
//   PORT        default 5181
//   LOANS_FILE  default data/loans.json
import { createServer } from "node:http";
import { createApi } from "./api.js";
import { loadLoans } from "./loans.js";

const port = Number(process.env.PORT ?? 5181);
const loans = loadLoans(process.env.LOANS_FILE ?? undefined);
const server = createServer(createApi(loans));
server.listen(port, "127.0.0.1", () => {
  console.log(`loan-amortization: ${loans.length} loans, http://127.0.0.1:${port}/loans (OpenAPI at /openapi.json)`);
});
const stop = () => server.close(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
