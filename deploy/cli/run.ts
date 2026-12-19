/// <reference types="node" />
import { spawn } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { Result } from "effect";
import type { z } from "zod";
import { parseJson } from "../../shared/json.ts";
import {
  CommandFailedError,
  CommandOutputError,
  CommandSpawnError,
  systemErrorCode,
  systemFailureReason,
} from "./errors.ts";
import type { CommandError } from "./errors.ts";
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

const SPAWN_REASONS = {
  NotFound: "it is not installed or not on PATH",
  PermissionDenied: "permission was denied",
  Failed: "the system refused to start it",
} as const;

function spawnFailure(command: string, cause: unknown): CommandSpawnError {
  const code = systemErrorCode(cause);
  const reason = code === undefined ? "Failed" : systemFailureReason(code);

  return new CommandSpawnError({
    operation: "run",
    reason,
    command,
    message: `Could not start ${command} because ${SPAWN_REASONS[reason]}. Install it or check its permissions, then run the command again.`,
    cause,
  });
}

/**
 * Spawns a subprocess, closing prompts and inheriting stdin when `input` is omitted, and optionally capturing stdout; fails only when the process cannot start.
 *
 * @returns The captured output and exit code, or `CommandSpawnError` when the process cannot start.
 */
export function run(
  command: string,
  args: readonly string[],
  { cwd, env, input, capture = false }: RunOptions = {},
): Promise<Result.Result<RunResult, CommandSpawnError>> {
  if (input === undefined) closePrompts();

  return new Promise((resolve) => {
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
    child.on("error", (cause) => {
      resolve(Result.fail(spawnFailure(command, cause)));
    });
    child.on("close", (code) => {
      resolve(Result.succeed({ code: code ?? 1, stdout, stderr }));
    });

    if (input !== undefined) child.stdin?.end(input);
  });
}

/**
 * Executes `command` via `run` and fails if the process cannot start or exits with a non-zero status code.
 *
 * @returns The captured output and exit code, `CommandSpawnError` when the process cannot start, or `CommandFailedError` when it exits with a non-zero status.
 */
export async function runChecked(
  command: string,
  args: readonly string[],
  options: RunOptions = {},
): Promise<Result.Result<RunResult, CommandError>> {
  const result = await run(command, args, options);

  if (Result.isFailure(result) || result.success.code === 0) return result;

  const subcommand = args[0] ?? "";

  return Result.fail(
    new CommandFailedError({
      operation: "runChecked",
      reason: "NonZeroExit",
      command,
      subcommand,
      exitCode: result.success.code,
      stderr: result.success.stderr,
      message: `${command} ${subcommand} failed (exit ${result.success.code}). Read the output above, fix the cause, then run the command again.`,
    }),
  );
}

/**
 * Parses the JSON that `command` printed to stdout and checks it against `schema`.
 *
 * @returns The parsed value, or `CommandOutputError` when `stdout` is not JSON or does not match `schema`; `wayForward` ends the shape message.
 */
export function parseCommandOutput<T>(
  operation: CommandOutputError["operation"],
  command: string,
  stdout: string,
  schema: z.ZodType<T>,
  wayForward: string,
): Result.Result<T, CommandOutputError> {
  const json = parseJson(stdout);

  if (Result.isFailure(json)) {
    return Result.fail(
      new CommandOutputError({
        operation,
        reason: "InvalidJson",
        command,
        message: `${command} printed output that is not JSON. Run the command again.`,
        cause: json.failure,
      }),
    );
  }

  const parsed = schema.safeParse(json.success);

  if (parsed.success) return Result.succeed(parsed.data);

  return Result.fail(
    new CommandOutputError({
      operation,
      reason: "UnexpectedShape",
      command,
      message: `${command} printed JSON in a shape Huia does not expect. ${wayForward}`,
      cause: parsed.error,
    }),
  );
}

/** Strips ANSI and VT control sequences from `text`. */
export function stripAnsi(text: string): string {
  return stripVTControlCharacters(text);
}
