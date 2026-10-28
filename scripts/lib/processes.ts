/// <reference types="node" />
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

const COLORS = [34, 35, 36, 33, 32, 31];
const KILL_AFTER_MS = 5000;
const useColor = process.stdout.isTTY;

/** A stable colour per process name, so a name keeps its colour across runs. */
function colorIndexFor(name: string): number {
  let sum = 0;

  for (let index = 0; index < name.length; index += 1) sum += name.charCodeAt(index);

  return sum % COLORS.length;
}

export type ProcessSpec = {
  name: string;
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
};

/**
 * Runs long-lived child processes with prefixed output. When any child exits,
 * or the launcher gets SIGINT/SIGTERM, every other child is stopped and the
 * launcher exits: non-zero if a child failed.
 */
export class ProcessGroup {
  #children = new Map<string, ChildProcess>();
  #labelWidth = 0;
  #stopping = false;
  #exitCode = 0;

  constructor() {
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => this.stop(0));
    }
  }

  log(name: string, message: string) {
    this.#labelWidth = Math.max(this.#labelWidth, name.length);
    const color = COLORS[colorIndexFor(name)];
    const label = name.padEnd(this.#labelWidth);
    const prefix = useColor ? `\x1b[${color}m${label} │\x1b[0m` : `${label} │`;
    process.stdout.write(`${prefix} ${message}\n`);
  }

  start({ name, command, args, env, cwd }: ProcessSpec) {
    if (this.#stopping) return;

    const child = spawn(command, args, {
      cwd,
      env: useColor ? { FORCE_COLOR: "1", ...env } : env,
      // Own process group, so stopping a child also stops whatever it spawned.
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    this.#children.set(name, child);
    this.#pipe(name, child.stdout);
    this.#pipe(name, child.stderr);
    child.on("error", (err) => {
      this.log(name, `failed to start: ${err.message}`);
      this.stop(1);
    });
    child.on("exit", (code, signal) => {
      this.#children.delete(name);

      if (this.#stopping) {
        if (this.#children.size === 0) process.exit(this.#exitCode);

        return;
      }

      this.log(name, `exited (${signal ?? `code ${code}`})`);
      this.stop(code === 0 ? 0 : 1);
    });
  }

  stop(exitCode: number) {
    this.#exitCode = Math.max(this.#exitCode, exitCode);

    if (this.#stopping) return;
    this.#stopping = true;

    if (this.#children.size === 0) process.exit(this.#exitCode);

    for (const child of this.#children.values()) signalGroup(child, "SIGTERM");
    setTimeout(() => {
      for (const child of this.#children.values()) signalGroup(child, "SIGKILL");
      process.exit(this.#exitCode || 1);
    }, KILL_AFTER_MS).unref();
  }

  #pipe(name: string, stream: Readable) {
    createInterface({ input: stream }).on("line", (line) => this.log(name, line));
  }
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.pid === undefined) return;

  try {
    process.kill(-child.pid, signal);
  } catch {
    // Already gone.
  }
}
