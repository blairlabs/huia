/// <reference types="node" />
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

const COLORS = [34, 35, 36, 33, 32, 31];
const KILL_AFTER_MS = 5000;
const useColor = process.stdout.isTTY;

function colorIndexFor(name: string): number {
  let sum = 0;

  for (let index = 0; index < name.length; index += 1) sum += name.charCodeAt(index);

  return sum % COLORS.length;
}

/** Configuration for spawning a supervised child process in a `ProcessGroup`. */
export type ProcessSpec = {
  name: string;
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
};

/** Coordinator for detached child processes with prefixed output logging and signal-driven shutdown. */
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

  /** Write a prefixed log line for `name` to stdout, widening the aligned label column as needed. */
  log(name: string, message: string) {
    this.#labelWidth = Math.max(this.#labelWidth, name.length);
    const color = COLORS[colorIndexFor(name)];
    const label = name.padEnd(this.#labelWidth);
    const prefix = useColor ? `\u001B[${color}m${label} │\u001B[0m` : `${label} │`;
    process.stdout.write(`${prefix} ${message}\n`);
  }

  /** Spawn a detached child process from a `ProcessSpec`, piping its output to `log` and stopping the group on failure or unexpected exit. */
  start({ name, command, args, env, cwd }: ProcessSpec) {
    if (this.#stopping) return;

    const child = spawn(command, args, {
      cwd,
      env: useColor ? { FORCE_COLOR: "1", ...env } : env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    this.#children.set(name, child);
    this.#pipe(name, child.stdout);
    this.#pipe(name, child.stderr);
    child.on("error", (err) => {
      this.log(
        name,
        `failed to start: ${err.message}. Check that the executable at that path exists and can run, then run pnpm dev again.`,
      );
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

  /** Stop all child process groups with `SIGTERM`, escalating to `SIGKILL` after 5 seconds. Exit with the highest recorded code, or `1` if escalation occurs with code `0`. */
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
    // oxlint-disable-next-line eslint/no-empty -- the process group may already have exited (ESRCH), and stopping is best-effort
  } catch {}
}
