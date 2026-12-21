/// <reference types="node" />
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Data, Effect, Runtime } from "effect";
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

/** Runs a script to its exit code. A script maps each of its own failures with `exitWith` first, so an unmapped one is a type error. */
export function runScript(
  program: Effect.Effect<void, CliExit | CliError.CliError, NodeServices.NodeServices>,
): void {
  NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
}

/** Logs an error's message (or raw value) to stderr and terminates the process with exit code `1`. For scripts that `runScript` does not run yet. */
export function exitOnError(cause: unknown): never {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exit(1);
}
