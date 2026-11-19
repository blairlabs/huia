/// <reference types="node" />
import { spawn } from "node:child_process";
import path from "node:path";
import { exitOnError } from "./lib/cli.ts";
import { ROOT, convexTempOverride } from "./lib/convex.ts";

const convexCli = path.join(ROOT, "node_modules/convex/bin/main.js");
const env = { ...process.env, TMPDIR: convexTempOverride() ?? process.env.TMPDIR };

const child = spawn(process.execPath, [convexCli, "dev", ...process.argv.slice(2)], {
  cwd: ROOT,
  env,
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => child.kill(signal));
}

child.on("error", exitOnError);

child.on("close", (code) => {
  process.exitCode = code ?? 1;
});
