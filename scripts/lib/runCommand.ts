/// <reference types="node" />
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { Data, Result } from "effect";

/** Output of a command that was spawned, with `code` set to `null` when a signal ended it. */
export type CommandResult = {
  code: number | null;
  stdout: string;
  stderr: string;
};

/** Failure returned when a command could not be spawned, as opposed to a spawned command that exited non-zero. */
export class CommandSpawnError extends Data.TaggedError("CommandSpawnError")<{
  readonly operation: "runCommand";
  readonly reason: "MissingExecutable" | "MissingWorkingDirectory" | "SpawnFailed";
  readonly command: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

type RunCommandOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  onStderr?: (chunk: string) => void;
};

function spawnError(
  command: string,
  cwd: string | undefined,
  cause: NodeJS.ErrnoException,
): CommandSpawnError {
  const missing = cause.code === "ENOENT";

  if (missing && cwd !== undefined && !existsSync(cwd)) {
    return new CommandSpawnError({
      operation: "runCommand",
      reason: "MissingWorkingDirectory",
      command,
      errorCode: cause.code,
      message: `${command} could not be run because the directory ${cwd} does not exist. Create it or fix the path and retry.`,
      cause,
    });
  }

  return new CommandSpawnError({
    operation: "runCommand",
    reason: missing ? "MissingExecutable" : "SpawnFailed",
    command,
    errorCode: cause.code,
    message: missing
      ? `${command} could not be run because it is not installed or not on PATH. Install it and retry.`
      : `${command} could not be started (${cause.code ?? cause.message}). Check that it is executable and retry.`,
    cause,
  });
}

/**
 * Spawn `command` with `args`, optionally feeding `input` and streaming stderr chunks.
 *
 * @returns The command's exit code and output, including a non-zero exit, or `CommandSpawnError` when the process could not be started.
 */
export function runCommand(
  command: string,
  args: readonly string[],
  { cwd, env, input, onStderr }: RunCommandOptions = {},
): Promise<Result.Result<CommandResult, CommandSpawnError>> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: Result.Result<CommandResult, CommandSpawnError>) => {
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
    child.on("error", (err: NodeJS.ErrnoException) =>
      finish(Result.fail(spawnError(command, cwd, err))),
    );
    child.on("close", (code) => finish(Result.succeed({ code, stdout, stderr })));

    if (input !== undefined) child.stdin?.end(input);
  });
}
