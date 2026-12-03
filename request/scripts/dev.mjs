// `npm run dev` / `npm start`: the web app on loopback only. This page has
// no gRPC data, so unlike sigma-moves there is no mock gRPC server to start.
// Vite runs with the offline guard (shared/offline-guard.mjs) preloaded, so
// any attempt to reach a non-loopback host (by the app, Vite, SvelteKit or a
// dependency) throws instead of leaving the machine. Submitted requests are
// written to outbox/ as JSON files (web/src/lib/server/gmail.ts).
//
//   WEB_PORT    web app (default 5179)
//   OUTBOX_DIR  where requests are written (default <project>/outbox)
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = (name) =>
  join(root, "node_modules", ".bin", process.platform === "win32" ? `${name}.cmd` : name);
const guard = pathToFileURL(join(root, "shared", "offline-guard.mjs")).href;
const env = {
  ...process.env,
  OUTBOX_DIR: process.env.OUTBOX_DIR ?? join(root, "outbox"),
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
