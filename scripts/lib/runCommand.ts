/// <reference types="node" />
import { spawn } from "node:child_process";

export type CommandResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  /** True when the executable does not exist (spawn failed with ENOENT). */
  missing: boolean;
};

type RunCommandOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Text to write to stdin, then close it. */
  input?: string;
  /** Also forward stderr chunks here while collecting them. */
  onStderr?: (chunk: string) => void;
};

/**
 * Runs a command to completion and collects its output. Resolves for every
 * exit code, including a missing executable, so callers decide what failure
 * means.
 */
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

    child.stdout?.on("data", (chunk: Buffer) => (stdout += chunk));
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk;
      onStderr?.(chunk.toString());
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
