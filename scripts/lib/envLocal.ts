/// <reference types="node" />
import path from "node:path";
import { Data, Effect, FileSystem } from "effect";
import { ROOT } from "./convex.ts";
import { failWithErrno } from "./errno.ts";

/** Failure returned when `.env.local` cannot be backed up or restored. */
export class EnvLocalError extends Data.TaggedError("EnvLocalError")<{
  readonly operation: "backUpEnvLocal" | "restoreEnvLocal";
  readonly reason: "FileSystemFailed";
  readonly path: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

function envLocalPaths(directory: string) {
  return {
    envLocal: path.join(directory, ".env.local"),
    backup: path.join(directory, ".env.local.dev-real-backup"),
    absent: path.join(directory, ".env.local.dev-real-absent"),
  };
}

function envLocalFailure(operation: EnvLocalError["operation"], envLocal: string) {
  return failWithErrno(
    ({ errorCode, cause }) =>
      new EnvLocalError({
        operation,
        reason: "FileSystemFailed",
        path: envLocal,
        errorCode,
        message: `${envLocal} could not be ${operation === "backUpEnvLocal" ? "backed up" : "restored"} (${errorCode ?? "unknown error"}). Fix the file permissions; a leftover .env.local.dev-real-* file is restored on the next run.`,
        cause,
      }),
  );
}

/**
 * Puts back the `.env.local` in `directory` that `backUpEnvLocal` recorded, and does nothing when no backup is left.
 *
 * @returns Nothing on success, or `EnvLocalError` when a file cannot be read, written or removed.
 */
export const restoreEnvLocal = Effect.fn("restoreEnvLocal")(function* (directory: string = ROOT) {
  const fs = yield* FileSystem.FileSystem;
  const { envLocal, backup, absent } = envLocalPaths(directory);

  yield* Effect.gen(function* () {
    if (yield* fs.exists(backup)) {
      yield* fs.writeFile(envLocal, yield* fs.readFile(backup));
      yield* fs.remove(backup);
      yield* fs.remove(absent, { force: true });
    } else if (yield* fs.exists(absent)) {
      yield* fs.remove(envLocal, { force: true });
      yield* fs.remove(absent);
    }
  }).pipe(
    Effect.catchTag("PlatformError", envLocalFailure("restoreEnvLocal", envLocal)),
    Effect.uninterruptible,
  );
});

/**
 * Records the `.env.local` in `directory`, or that there is none, for `restoreEnvLocal`.
 *
 * @returns Nothing on success, or `EnvLocalError` when a file cannot be read or written.
 */
export const backUpEnvLocal = Effect.fn("backUpEnvLocal")(function* (directory: string = ROOT) {
  const fs = yield* FileSystem.FileSystem;
  const { envLocal, backup, absent } = envLocalPaths(directory);

  yield* Effect.gen(function* () {
    if (yield* fs.exists(envLocal)) yield* fs.writeFile(backup, yield* fs.readFile(envLocal));
    else yield* fs.writeFileString(absent, "");
  }).pipe(
    Effect.catchTag("PlatformError", envLocalFailure("backUpEnvLocal", envLocal)),
    Effect.uninterruptible,
  );
});
