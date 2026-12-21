import { Data, Effect, Layer, Path, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { RunResult } from "./run.ts";

/** A command that a test's `ChildProcessSpawner` was asked to run, with its stdin as text (`undefined` when inherited). */
export type SpawnedCommand = {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: ChildProcess.CommandOptions;
  readonly input: string | undefined;
};

const ExitStatus = Data.taggedEnum<ChildProcessSpawner.ExitStatus>();

/**
 * Builds a `ChildProcessSpawner` Layer that records each command and gives it the result `answer` returns, without starting a process. Anything `answer` omits is a clean exit with no output.
 *
 * @returns The Layer, with the real `Path`, and the commands spawned so far.
 */
export function recordCommands(
  answer: (command: SpawnedCommand) => Partial<RunResult> = () => ({}),
) {
  const spawned: SpawnedCommand[] = [];

  const spawner = ChildProcessSpawner.make(
    Effect.fnUntraced(function* (command) {
      if (!ChildProcess.isStandardCommand(command)) {
        return yield* Effect.die("The deploy CLI spawns only single commands.");
      }

      const { stdin } = command.options;

      const record: SpawnedCommand = {
        command: command.command,
        args: command.args.map(String),
        options: command.options,
        input: Stream.isStream(stdin)
          ? yield* Stream.mkString(Stream.decodeText(stdin))
          : undefined,
      };

      spawned.push(record);

      const { code = 0, stdout = "", stderr = "" } = answer(record);
      const exitCode = ChildProcessSpawner.ExitCode(code);

      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(exitCode),
        exitStatus: Effect.succeed(ExitStatus.Exited({ code: exitCode })),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        stdin: Sink.drain,
        stdout: Stream.encodeText(Stream.make(stdout)),
        stderr: Stream.encodeText(Stream.make(stderr)),
        all: Stream.encodeText(Stream.make(stdout, stderr)),
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void),
      });
    }),
  );

  return {
    spawned,
    layer: Layer.merge(Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner), Path.layer),
  };
}
