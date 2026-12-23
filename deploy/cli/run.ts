/// <reference types="node" />
import { stripVTControlCharacters } from "node:util";
import { Effect, Match, Predicate, Result, Stream } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { z } from "zod";
import { parseJson } from "../../shared/json.ts";
import {
  CommandFailedError,
  CommandOutputError,
  CommandSpawnError,
  systemFailureReason,
} from "./errors.ts";

const FORCE_KILL_AFTER = "5 seconds";

/** Subprocess options for working directory, extra environment variables, stdin as text (`input`) or an open file (`stdinFd`), and stdout capture. */
export type RunOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
  stdinFd?: number;
  capture?: boolean;
};

/** Completed subprocess outcome with exit `code` (`1` if signal-terminated), `stderr` text, and `stdout` text (empty unless `capture` is set). */
export type RunResult = { code: number; stdout: string; stderr: string };

const SPAWN_REASONS = {
  NotFound: "it is not installed or not on PATH",
  PermissionDenied: "permission was denied",
  Failed: "the system refused to start it",
} as const;

function failSpawn(command: string) {
  return ({ reason }: PlatformError.PlatformError): Effect.Effect<never, CommandSpawnError> => {
    if (Predicate.isTagged(reason, "BadArgument")) return Effect.die(reason);

    const failure = systemFailureReason(reason._tag);

    return Effect.fail(
      new CommandSpawnError({
        operation: "run",
        reason: failure,
        command,
        message: `Could not start ${command} because ${SPAWN_REASONS[failure]}. Install it or check its permissions, then run the command again.`,
        cause: reason.cause,
      }),
    );
  };
}

/**
 * Spawns a subprocess, inheriting stdin when `input` and `stdinFd` are omitted, showing its stderr as it arrives, and optionally capturing stdout, which otherwise goes straight to the terminal.
 *
 * The child stays in this process's group, so it can read the terminal and Ctrl-C reaches it. Interrupting the effect stops it with `SIGTERM`, then `SIGKILL` if it is still running after 5 seconds.
 *
 * @returns The captured output and exit code, including a non-zero one, or `CommandSpawnError` when the process cannot start. Arguments that cannot be passed to a process are a defect.
 */
export const run = Effect.fn("run")(function* (
  command: string,
  args: readonly string[],
  { cwd, env, input, stdinFd, capture = false }: RunOptions = {},
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const child = yield* spawner
    .spawn(
      ChildProcess.make(command, args, {
        cwd,
        env,
        extendEnv: true,
        detached: false,
        forceKillAfter: FORCE_KILL_AFTER,
        stdin: input === undefined ? (stdinFd ?? "inherit") : Stream.encodeText(Stream.make(input)),
        stdout: capture ? "pipe" : "inherit",
        stderr: "pipe",
      }),
    )
    .pipe(Effect.catchTag("PlatformError", failSpawn(command)));

  const [stdout, stderr, status] = yield* Effect.all(
    [
      Stream.mkString(Stream.decodeText(child.stdout)),
      child.stderr.pipe(
        Stream.decodeText,
        Stream.tap((chunk) => Effect.sync(() => process.stderr.write(chunk))),
        Stream.mkString,
      ),
      child.exitStatus,
    ],
    { concurrency: "unbounded" },
  ).pipe(Effect.orDie);

  const result: RunResult = {
    code: Match.valueTags(status, { Exited: ({ code }) => code, Signaled: () => 1 }),
    stdout,
    stderr,
  };

  return result;
}, Effect.scoped);

/**
 * Executes `command` via `run` and fails if the process cannot start or exits with a non-zero status code.
 *
 * @returns The captured output and exit code, `CommandSpawnError` when the process cannot start, or `CommandFailedError` when it exits with a non-zero status.
 */
export const runChecked = Effect.fn("runChecked")(function* (
  command: string,
  args: readonly string[],
  options: RunOptions = {},
) {
  const result = yield* run(command, args, options);

  if (result.code === 0) return result;

  const subcommand = args[0] ?? "";

  return yield* new CommandFailedError({
    operation: "runChecked",
    reason: "NonZeroExit",
    command,
    subcommand,
    exitCode: result.code,
    stderr: result.stderr,
    message: `${command} ${subcommand} failed (exit ${result.code}). Read the output above, fix the cause, then run the command again.`,
  });
});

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
