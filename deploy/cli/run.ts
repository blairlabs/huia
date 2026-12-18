/// <reference types="node" />
import { spawn } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { closePrompts } from "./prompt.ts";

/** Subprocess options for working directory, extra environment variables, stdin input, and stdout capture. */
export type RunOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  capture?: boolean;
};

/** Completed subprocess outcome with exit `code` (`1` if signal-terminated), `stderr` text, and `stdout` text (empty unless `capture` is set). */
export type RunResult = { code: number; stdout: string; stderr: string };

/** Spawns a subprocess, closing prompts and inheriting stdin when `input` is omitted, and optionally capturing stdout. */
export function run(
  command: string,
  args: readonly string[],
  { cwd, env, input, capture = false }: RunOptions = {},
): Promise<RunResult> {
  if (input === undefined) closePrompts();

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: [input === undefined ? "inherit" : "pipe", capture ? "pipe" : "inherit", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
      process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));

    if (input !== undefined) child.stdin?.end(input);
  });
}

/** Executes `command` via `run` and throws if the process exits with a non-zero status code. */
export async function runOrThrow(
  command: string,
  args: readonly string[],
  options: RunOptions = {},
): Promise<RunResult> {
  const result = await run(command, args, options);

  if (result.code !== 0)
    throw new Error(`${command} ${args[0] ?? ""} failed (exit ${result.code})`);

  return result;
}

/** Strips ANSI and VT control sequences from `text`. */
export function stripAnsi(text: string): string {
  return stripVTControlCharacters(text);
}
