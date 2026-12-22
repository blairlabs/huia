/// <reference types="node" />
import { Data, Effect, Match, Predicate, Stream } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { errnoCode } from "./errno.ts";

const FORCE_KILL_AFTER = "5 seconds";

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

/**
 * Translates the spawner's failure to start `command`. The spawner checks `cwd` through `FileSystem` before it starts the process, so a `NotFound` from there is the directory.
 *
 * @returns `CommandSpawnError`, or a defect when Node cannot pass the arguments to a process.
 */
function spawnFailure(
  command: string,
  cwd: string | undefined,
  { reason }: PlatformError.PlatformError,
): Effect.Effect<never, CommandSpawnError> {
  if (Predicate.isTagged(reason, "BadArgument")) return Effect.die(reason);

  const { cause } = reason;
  const errorCode = errnoCode(cause);
  const failure = { operation: "runCommand", command, errorCode, cause } as const;

  if (!Predicate.isTagged(reason, "NotFound")) {
    return Effect.fail(
      new CommandSpawnError({
        ...failure,
        reason: "SpawnFailed",
        message: `${command} could not be started (${errorCode ?? reason.message}). Check that it is executable and retry.`,
      }),
    );
  }

  if (reason.module === "FileSystem") {
    return Effect.fail(
      new CommandSpawnError({
        ...failure,
        reason: "MissingWorkingDirectory",
        message: `${command} could not be run because the directory ${cwd} does not exist. Create it or fix the path and retry.`,
      }),
    );
  }

  return Effect.fail(
    new CommandSpawnError({
      ...failure,
      reason: "MissingExecutable",
      message: `${command} could not be run because it is not installed or not on PATH. Install it and retry.`,
    }),
  );
}

/**
 * Spawn `command` with `args`, optionally feeding `input` and streaming stderr chunks.
 *
 * The child stays in this process's group, so Ctrl-C in the terminal reaches it. Interrupting the effect stops it with `SIGTERM`, then `SIGKILL` if it is still running after 5 seconds.
 *
 * @returns The command's exit code and output, including a non-zero exit, or `CommandSpawnError` when the process could not be started. Arguments that cannot be passed to a process are a defect.
 */
export const runCommand = Effect.fn("runCommand")(function* (
  command: string,
  args: readonly string[],
  { cwd, env, input, onStderr }: RunCommandOptions = {},
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const child = yield* spawner
    .spawn(
      ChildProcess.make(command, args, {
        cwd,
        env,
        detached: false,
        forceKillAfter: FORCE_KILL_AFTER,
        stdin: input === undefined ? "ignore" : Stream.encodeText(Stream.make(input)),
      }),
    )
    .pipe(Effect.catchTag("PlatformError", (error) => spawnFailure(command, cwd, error)));

  const [stdout, stderr, status] = yield* Effect.all(
    [
      Stream.mkString(Stream.decodeText(child.stdout)),
      child.stderr.pipe(
        Stream.decodeText,
        Stream.tap((chunk) => Effect.sync(() => onStderr?.(chunk))),
        Stream.mkString,
      ),
      child.exitStatus,
    ],
    { concurrency: "unbounded" },
  ).pipe(Effect.orDie);

  const result: CommandResult = {
    code: Match.valueTags(status, { Exited: ({ code }) => code, Signaled: () => null }),
    stdout,
    stderr,
  };

  return result;
}, Effect.scoped);

const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Signals to send in place of the ones received, for a command that cleans up only on some signals. */
type SignalReplacements = Partial<Record<(typeof FORWARDED_SIGNALS)[number], NodeJS.Signals>>;

/** Sends `signal` to the process `pid`, which may already have exited. */
function sendSignal(pid: number, signal: NodeJS.Signals) {
  return Effect.ignore(Effect.try(() => process.kill(pid, signal)));
}

/**
 * Holds the signals this process receives until the scope closes, for a child that is about to start.
 *
 * @returns `forwardTo`, which sends a process ID the signals received so far, then each later one as it arrives, and `wasReplaced`, which tells whether any was sent as its replacement in `forwardAs`.
 */
const holdSignals = Effect.fnUntraced(function* (forwardAs: SignalReplacements) {
  const held: NodeJS.Signals[] = [];
  let childPid: number | undefined;
  let replaced = false;

  const receive = (received: (typeof FORWARDED_SIGNALS)[number]) => {
    const signal = forwardAs[received] ?? received;
    replaced ||= signal !== received;

    if (childPid === undefined) held.push(signal);
    else Effect.runSync(sendSignal(childPid, signal));
  };

  yield* Effect.acquireRelease(
    Effect.sync(() => {
      for (const signal of FORWARDED_SIGNALS) process.on(signal, receive);
    }),
    () =>
      Effect.sync(() => {
        for (const signal of FORWARDED_SIGNALS) process.off(signal, receive);
      }),
  );

  const forwardTo = (pid: number) =>
    Effect.suspend(() => {
      childPid = pid;

      return Effect.forEach(held, (signal) => sendSignal(pid, signal), { discard: true });
    });

  return { forwardTo, wasReplaced: () => replaced };
});

/**
 * Runs `command` in this terminal and records its exit code as `process.exitCode`, or `1` when a signal ended it.
 *
 * The child decides when to stop: `SIGINT`, `SIGTERM` and `SIGHUP` are forwarded to it, and interrupting the effect waits for it to exit. A signal named in `forwardAs` is sent as its replacement, and the recorded exit code is then `1`, as if the original signal had ended the command.
 *
 * @returns Nothing once the command exits, or `CommandSpawnError` when it could not be started.
 */
export const runInForeground = Effect.fn("runInForeground")(
  function* (
    command: string,
    args: readonly string[],
    {
      cwd,
      env,
      forwardAs = {},
    }: Pick<RunCommandOptions, "cwd" | "env"> & { forwardAs?: SignalReplacements },
  ) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const signals = yield* holdSignals(forwardAs);

    const child = yield* spawner
      .spawn(
        ChildProcess.make(command, args, {
          cwd,
          env,
          detached: false,
          stdin: "inherit",
          stdout: "inherit",
          stderr: "inherit",
        }),
      )
      .pipe(Effect.catchTag("PlatformError", (error) => spawnFailure(command, cwd, error)));

    yield* signals.forwardTo(child.pid);
    const status = yield* Effect.orDie(child.exitStatus);

    process.exitCode = Match.valueTags(status, {
      Exited: ({ code }) => (signals.wasReplaced() ? 1 : Number(code)),
      Signaled: () => 1,
    });
  },
  Effect.scoped,
  Effect.uninterruptible,
);
