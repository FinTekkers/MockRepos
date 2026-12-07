// `npm run dev` / `npm start` runs this (through scripts/dev.mjs, with the
// offline guard preloaded). Binds 127.0.0.1 only.
//
//   PORT         default 5198
//   TRADES_FILE  default data/trades.json
import { createServer } from "node:http";
import { createApi } from "./api.js";
import { loadSamples } from "./samples.js";

const port = Number(process.env.PORT ?? 5198);
const samples = loadSamples(process.env.TRADES_FILE ?? undefined);
const server = createServer(createApi(samples));
server.listen(port, "127.0.0.1", () => {
  console.log(`repo-calculator: ${samples.length} sample trades, http://127.0.0.1:${port}/samples`);
});
const stop = () => server.close(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
