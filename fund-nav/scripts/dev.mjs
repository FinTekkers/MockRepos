// `npm run dev` / `npm start`: the web app on loopback only. This starter
// has no gRPC backend: the recorded closes are read from data/ by the
// server load (web/src/lib/server/fund.ts), so unlike sigma-moves there is
// no mock server to start. Vite runs with the offline guard
// (shared/offline-guard.mjs) preloaded, so any attempt to reach a
// non-loopback host (by the app, Vite, SvelteKit or a dependency) throws
// instead of leaving the machine.
//
//   WEB_PORT       web app (default 5212)
//   FUND_DATA_DIR  data folder (default <project>/data)
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = (name) =>
  join(root, "node_modules", ".bin", process.platform === "win32" ? `${name}.cmd` : name);
const guard = pathToFileURL(join(root, "shared", "offline-guard.mjs")).href;
const env = {
  ...process.env,
  FUND_DATA_DIR: process.env.FUND_DATA_DIR ?? join(root, "data"),
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${guard}`.trim(),
};

const child = spawn(bin("vite"), ["dev"], { cwd: join(root, "web"), env, stdio: "inherit" });
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
const stop = () => {
  if (child.exitCode === null) child.kill("SIGTERM");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
