// `npm run dev` / `npm start`: the REST API on 127.0.0.1 only. There is no
// gRPC backend and no UI (FinTekkers has no fee model to mock). The server
// runs under tsx with the offline guard (shared/offline-guard.mjs)
// preloaded, so any attempt to reach a non-loopback host throws instead of
// leaving the machine.
//
//   PORT        REST API (default 5213)
//   SAMPLES_FILE  sample NAV paths (default data/samples.json)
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

const child = spawn(bin("tsx"), ["src/server.ts"], { cwd: root, env, stdio: "inherit" });
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
const stop = () => {
  if (child.exitCode === null) child.kill("SIGTERM");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
