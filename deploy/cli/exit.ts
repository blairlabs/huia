import { Console, Data, Effect, Runtime } from "effect";
import type { Terminal } from "effect";
import type { CliError } from "effect/cli";
import type { DeployCliError } from "./errors.ts";

/** A failure already shown to the person running the CLI; `runMain` exits with `exitCode` without logging it again. */
export class CliExit extends Data.TaggedError("CliExit")<{ readonly exitCode: number }> {
  /** Exit code `runMain` reads from the failure. */
  override readonly [Runtime.errorExitCode] = this.exitCode;

  /** Marker that tells `runMain` the failure is already shown, so it does not log it. */
  override readonly [Runtime.errorReported] = false;
}

function exitWith(exitCode: number) {
  return (failure: DeployCliError) =>
    Effect.andThen(Console.error(failure.message), Effect.fail(new CliExit({ exitCode })));
}

/**
 * Prints each expected failure's message to standard error and turns it into its exit code, the only place the deploy CLI chooses one.
 *
 * `CliError` passes through: `Command.run` has already printed the usage, and `runMain` exits with its code. A `QuitError` from a prompt the user quit is an interruption, as `Command.run` treats it.
 *
 * @returns `program` with every `DeployCliError` replaced by a `CliExit`.
 */
export function exitOnFailure<A, R>(
  program: Effect.Effect<A, DeployCliError | CliError.CliError | Terminal.QuitError, R>,
): Effect.Effect<A, CliExit | CliError.CliError, R> {
  return Effect.catchTags(program, {
    QuitError: () => Effect.interrupt,
    FileAccessError: exitWith(1),
    DotenvValueError: exitWith(1),
    SettingMissingError: exitWith(1),
    SettingInvalidError: exitWith(1),
    TerminalRequiredError: exitWith(1),
    ServerLockError: exitWith(1),
    CommandSpawnError: exitWith(1),
    CommandFailedError: exitWith(1),
    CommandOutputError: exitWith(1),
    HttpRequestError: exitWith(1),
    RetryDeclinedError: exitWith(1),
    CloudflareError: exitWith(1),
    ConvexActionError: exitWith(1),
    RegistryError: exitWith(1),
    ReleaseError: exitWith(1),
    ConvexSetupError: exitWith(1),
    ServiceApiError: exitWith(1),
    StartupTimeoutError: exitWith(1),
  });
}
