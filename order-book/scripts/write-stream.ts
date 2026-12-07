// `npm run stream`: writes data/synthetic-orders.json, the default SYNTHETIC
// order stream (web/src/lib/engine/stream.ts, DEFAULT_STREAM). Not needed to
// run: the file is committed, and web/src/tests/stream.test.ts checks that
// it still equals the generator's output. Re-run after changing the
// generator. No network.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_STREAM, generateStream, streamFile } from "../web/src/lib/engine/stream";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "synthetic-orders.json");
const commands = generateStream(DEFAULT_STREAM);
const { commands: _c, ...head } = streamFile(commands);
// One command per line keeps diffs readable.
const body = commands.map((c) => "    " + JSON.stringify(c)).join(",\n");
const text = JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "commands": [\n${body}\n  ]\n}\n`);
writeFileSync(out, text);
console.log(`wrote ${commands.length} commands to ${out}`);
