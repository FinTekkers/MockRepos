// `npm run dev` / `npm start` runs this (through scripts/dev.mjs, with the
// offline guard preloaded). Binds 127.0.0.1 only.
//
//   PORT          default 5213
//   SAMPLES_FILE  default data/samples.json
import { createServer } from "node:http";
import { createApi } from "./api.js";
import { loadSamples } from "./navs.js";

const port = Number(process.env.PORT ?? 5213);
const samples = loadSamples(process.env.SAMPLES_FILE ?? undefined);
const server = createServer(createApi(samples));
server.listen(port, "127.0.0.1", () => {
  console.log(`fee-calculator: ${samples.length} samples, http://127.0.0.1:${port}/samples (OpenAPI at /openapi.json)`);
});
const stop = () => server.close(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
