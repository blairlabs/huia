/// <reference types="node" />
import path from "node:path";
import { Effect } from "effect";
import { exitWith, exitWithRecordedCode, runScript } from "./lib/cli.ts";
import { ROOT, convexTempOverride } from "./lib/convex.ts";
import { runInForeground } from "./lib/runCommand.ts";

/** Path of the Convex CLI, which gets every argument. This script is not an `effect/cli` command because a command rejects flags it does not define. */
const convexCli = path.join(ROOT, "node_modules/convex/bin/main.js");
const args = [convexCli, "dev", ...process.argv.slice(2)];

/** The Convex CLI stops its local backend only on `SIGINT`; any other signal ends the CLI and leaves the backend running. */
const forwardAs = { SIGTERM: "SIGINT", SIGHUP: "SIGINT" } as const;
const env = { ...process.env, TMPDIR: convexTempOverride() ?? process.env.TMPDIR };

runScript(
  runInForeground(process.execPath, args, { cwd: ROOT, env, forwardAs }).pipe(
    Effect.catchTag("CommandSpawnError", exitWith(1)),
  ),
  { teardown: exitWithRecordedCode },
);
