// `npm run dev` / `npm start` runs this (through scripts/dev.mjs, with the
// offline guard preloaded). Binds 127.0.0.1 only.
//
//   PORT      default 5203
//   DATA_DIR  identifiers.json and samples/ (default data/)
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApi, loadData } from "./api.js";

const port = Number(process.env.PORT ?? 5203);
const dir = process.env.DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const data = loadData(dir);
const server = createServer(createApi(data));
server.listen(port, "127.0.0.1", () => {
  console.log(
    `market-data-normalizer: ${data.identifiers.securities.length} mapped securities, ${data.samples.size} synthetic samples, http://127.0.0.1:${port} (OpenAPI at /openapi.json)`,
  );
});
const stop = () => server.close(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
