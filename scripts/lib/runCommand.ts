/// <reference types="node" />
import { spawn } from "node:child_process";

/** Result of spawning an external command, with `missing` set when the executable is `ENOENT`. */
export type CommandResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  missing: boolean;
};

type RunCommandOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  onStderr?: (chunk: string) => void;
};

/** Spawn `command` with `args`, optionally feeding `input` and streaming stderr chunks, and resolve with a `CommandResult` even on failure. */
export function runCommand(
  command: string,
  args: readonly string[],
  { cwd, env, input, onStderr }: RunCommandOptions = {},
): Promise<CommandResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: CommandResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const child = spawn(command, args, {
      cwd,
      env,
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
      onStderr?.(chunk);
    });
    child.on("error", (err: NodeJS.ErrnoException) => {
      finish({
        code: null,
        stdout,
        stderr: stderr || err.message,
        missing: err.code === "ENOENT",
      });
    });
    child.on("close", (code) => finish({ code, stdout, stderr, missing: false }));

    if (input !== undefined) child.stdin?.end(input);
  });
}
