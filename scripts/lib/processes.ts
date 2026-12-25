/// <reference types="node" />
import { Console, Deferred, Effect, Match, Predicate, Scope, Stream } from "effect";
import type { Duration, PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { CliExit } from "./cli.ts";

const COLORS = [34, 35, 36, 33, 32, 31];
const useColor = process.stdout.isTTY;

function colorIndexFor(name: string): number {
  let sum = 0;

  for (let index = 0; index < name.length; index += 1) sum += name.charCodeAt(index);

  return sum % COLORS.length;
}

/** Configuration for spawning a supervised child process in a process group from `acquireProcessGroup`. */
export type ProcessSpec = {
  name: string;
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
};

/**
 * Starts child processes that stop together, with their output logged under aligned name prefixes.
 *
 * Closing the scope stops the exit watchers, then the children, then their output, because scopes close in reverse order. It sends every child's process group `SIGTERM` at once, then `SIGKILL` to those still running after `forceKillAfter`. From here on a signal is the normal way to stop the script, so `process.exitCode` is recorded for `exitWithRecordedCode`: `0`, or `1` once a child fails.
 *
 * @returns `log`, `start`, and `stopped`, which waits for the first child to exit and fails with `CliExit` unless that child exited with code `0`.
 */
export const acquireProcessGroup = Effect.fnUntraced(function* (
  forceKillAfter: Duration.Input = "5 seconds",
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const scope = yield* Effect.scope;
  const outputScope = yield* Scope.fork(scope);
  const childScope = yield* Scope.fork(scope, "parallel");
  const stopped = yield* Deferred.make<void, CliExit>();
  let labelWidth = 0;

  yield* Effect.sync(() => {
    process.exitCode = 0;
  });

  const log = (name: string, message: string) =>
    Effect.suspend(() => {
      labelWidth = Math.max(labelWidth, name.length);
      const label = name.padEnd(labelWidth);
      const color = COLORS[colorIndexFor(name)];
      const prefix = useColor ? `\u001B[${color}m${label} │\u001B[0m` : `${label} │`;

      return Console.log(`${prefix} ${message}`);
    });

  const stopAfterFailure = Effect.suspend(() => {
    process.exitCode = 1;

    return Deferred.fail(stopped, new CliExit({ exitCode: 1 }));
  });

  const logLines = (name: string, output: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
    output.pipe(
      Stream.decodeText,
      Stream.splitLines,
      Stream.runForEach((line) => log(name, line)),
      Effect.forkIn(outputScope),
    );

  const watchExit = Effect.fnUntraced(function* (
    name: string,
    child: ChildProcessSpawner.ChildProcessHandle,
  ) {
    const status = yield* Effect.orDie(child.exitStatus);

    if (yield* Deferred.isDone(stopped)) return;

    const reason = Match.valueTags(status, {
      Exited: ({ code }) => `code ${code}`,
      Signaled: ({ signal }) => signal,
    });

    yield* log(name, `exited (${reason})`);

    if (Predicate.isTagged(status, "Exited") && status.code === 0) {
      yield* Deferred.succeed(stopped, undefined);
    } else {
      yield* stopAfterFailure;
    }
  });

  const start = Effect.fn("ProcessGroup.start")(
    function* ({ name, command, args, env, cwd }: ProcessSpec) {
      const child = yield* spawner
        .spawn(
          ChildProcess.make(command, args, {
            cwd,
            env: useColor ? { FORCE_COLOR: "1", ...env } : env,
            detached: true,
            forceKillAfter,
            stdin: "ignore",
          }),
        )
        .pipe(Scope.provide(childScope));

      yield* logLines(name, child.stdout);
      yield* logLines(name, child.stderr);
      yield* Effect.forkIn(watchExit(name, child), scope);
    },
    (started, { name }) =>
      started.pipe(
        Effect.catchTag("PlatformError", ({ reason }) =>
          Effect.andThen(
            log(
              name,
              `failed to start: ${reason.message}. Check that the executable at that path exists and can run, then run pnpm dev again.`,
            ),
            stopAfterFailure,
          ),
        ),
        Effect.asVoid,
      ),
  );

  return { log, start, stopped: Deferred.await(stopped) };
});
