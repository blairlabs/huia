import { Effect, FileSystem } from "effect";
import { failFileAccess } from "./errors.ts";
import { PROGRESS_FILE } from "./paths.ts";

const readFinished = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs.readFileString(PROGRESS_FILE).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")),
    Effect.catchTag("PlatformError", failFileAccess("readFile", PROGRESS_FILE)),
  );

  return new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
});

/**
 * Returns whether `step` has already been recorded as complete in `PROGRESS_FILE`.
 *
 * @returns Whether `step` is recorded, or `FileAccessError` when `PROGRESS_FILE` cannot be read.
 */
export const isFinished = Effect.fn(function* (step: string) {
  return (yield* readFinished).has(step);
});

/**
 * Records `step` in `PROGRESS_FILE` as a unique line, writing the file with mode `0o600`.
 *
 * Uninterruptible, because an interrupted write would leave the file truncated.
 *
 * @returns Nothing on success, or `FileAccessError` when `PROGRESS_FILE` cannot be read or written.
 */
export const markFinished = Effect.fn(function* (step: string) {
  const fs = yield* FileSystem.FileSystem;
  const finished = yield* readFinished;

  finished.add(step);

  yield* fs
    .writeFileString(PROGRESS_FILE, `${[...finished].join("\n")}\n`, { mode: 0o600 })
    .pipe(Effect.catchTag("PlatformError", failFileAccess("writeFile", PROGRESS_FILE)));
}, Effect.uninterruptible);
