// `npm run dev` / `npm start`: the mock gRPC server and the web app
// together, on loopback only. Ctrl-C stops both; if either exits, the other
// is stopped. Both run with the offline guard (shared/offline-guard.mjs)
// preloaded, so any attempt to reach a non-loopback host (by the app, Vite,
// SvelteKit or a dependency) throws instead of leaving the machine.
//
//   MOCK_GRPC_ADDR  mock gRPC server (default 127.0.0.1:50055)
//   WEB_PORT        web app (default 5177)
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = (name) =>
  join(root, "node_modules", ".bin", process.platform === "win32" ? `${name}.cmd` : name);
const guard = pathToFileURL(join(root, "shared", "offline-guard.mjs")).href;
const env = {
  ...process.env,
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${guard}`.trim(),
};

const children = [
  spawn(bin("tsx"), ["mock-services/src/server.ts"], { cwd: root, env, stdio: "inherit" }),
  spawn(bin("vite"), ["dev"], { cwd: join(root, "web"), env, stdio: "inherit" }),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  process.exitCode = code;
}
for (const c of children) c.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
