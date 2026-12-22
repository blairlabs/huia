/// <reference types="node" />
import { NodeServices } from "@effect/platform-node";
import { Cause, Console, Context, Data, Effect, Exit, Runtime } from "effect";
import { CliConfig, Command, GlobalFlag } from "effect/cli";
import type { CliError } from "effect/cli";

/** A failure already shown to the person running the script; `runMain` exits with `exitCode` without logging it again. */
export class CliExit extends Data.TaggedError("CliExit")<{ readonly exitCode: number }> {
  /** Exit code `runMain` reads from the failure. */
  override readonly [Runtime.errorExitCode] = this.exitCode;

  /** Marker that tells `runMain` the failure is already shown, so it does not log it. */
  override readonly [Runtime.errorReported] = false;
}

/** Builds the `Effect.catchTags` handler that prints a failure's message to standard error and exits with `exitCode`. */
export function exitWith(exitCode: number) {
  return (failure: { readonly message: string }): Effect.Effect<never, CliExit> =>
    Effect.andThen(Console.error(failure.message), Effect.fail(new CliExit({ exitCode })));
}

/**
 * Runs `command` on the process arguments; `--help` is its only built-in flag.
 *
 * @returns Nothing on success, the command's own failure, or `CliError` after printing the usage for arguments it cannot parse.
 */
export function runCommandLine<Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
): Effect.Effect<void, E | CliError.CliError, R | Command.Environment> {
  return Command.run(command, { version: "" }).pipe(
    Effect.provideService(CliConfig.CliConfig, CliConfig.make({ builtIns: [GlobalFlag.Help] })),
  );
}

const SIGNAL_EXIT_CODES = [
  ["SIGINT", 130],
  ["SIGTERM", 143],
  ["SIGHUP", 129],
] as const;

/**
 * `NodeRuntime.runMain` with three differences: SIGHUP also interrupts the program, so its scopes stop their processes when the terminal closes; each signal keeps its own exit code; and a failure exits only once its output is written, because `process.exit` drops what a pipe has not taken yet.
 */
const runMain = Runtime.makeRunMain(({ fiber, teardown }) => {
  let signalled = false;

  const listeners = SIGNAL_EXIT_CODES.map(([signal, exitCode]) => {
    const interrupt = () => {
      signalled = true;
      fiber.interruptUnsafe(fiber.id, Context.make(Runtime.InterruptExitCode, exitCode));
    };

    process.on(signal, interrupt);

    return { signal, interrupt };
  });

  fiber.addObserver((exit) => {
    for (const { signal, interrupt } of listeners) process.off(signal, interrupt);

    teardown(exit, (code) => {
      if (signalled) process.exit(code);

      if (code !== 0) {
        process.stdout.write("", () => process.stderr.write("", () => process.exit(code)));
      }
    });
  });
});

/** Exits an interrupted script with the `process.exitCode` it recorded, or the signal's own code when it recorded none. An interrupted fiber drops its own result, so this is how a script that is stopped by a signal picks its exit code. */
export const exitWithRecordedCode: Runtime.Teardown = (exit, onExit) => {
  const interrupted = Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause);

  if (interrupted && process.exitCode !== undefined) onExit(Number(process.exitCode));
  else Runtime.defaultTeardown(exit, onExit);
};

/** Runs a script to its exit code, which `teardown` can override. A script maps each of its own failures with `exitWith` first, so an unmapped one is a type error. */
export function runScript(
  program: Effect.Effect<void, CliExit | CliError.CliError, NodeServices.NodeServices>,
  options?: { readonly teardown?: Runtime.Teardown },
): void {
  runMain(program.pipe(Effect.provide(NodeServices.layer)), options);
}

/** Logs an error's message (or raw value) to stderr and terminates the process with exit code `1`. For scripts that `runScript` does not run yet. */
export function exitOnError(cause: unknown): never {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exit(1);
}
