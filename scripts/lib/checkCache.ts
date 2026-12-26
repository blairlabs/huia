import { Data, Effect, FileSystem, Predicate, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import { failWithErrno } from "./errno.ts";

/**
 * Record of the last finished `check:changed` run: the input key it ran for, whether every step passed, and the lines to replay when the inputs are unchanged (the summary, preceded by the output of each failed step).
 */
export type CacheEntry = { key: string; passed: boolean; output: ReadonlyArray<string> };

/** Failure returned when the `check:changed` cache file exists but cannot be read. */
export class CheckCacheError extends Data.TaggedError("CheckCacheError")<{
  readonly operation: "readCache";
  readonly reason: "ReadFailed";
  readonly path: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

function isCacheEntry(value: unknown): value is CacheEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "key" in value &&
    typeof value.key === "string" &&
    "passed" in value &&
    typeof value.passed === "boolean" &&
    "output" in value &&
    Array.isArray(value.output) &&
    value.output.every(Predicate.isString)
  );
}

/**
 * Read the last finished run from the cache file at `cachePath`.
 *
 * @returns The cache entry, `undefined` when the file is missing or its content is not a cache entry (the next finished run rewrites it), or `CheckCacheError` when the file exists but cannot be read.
 */
export const readCache = Effect.fn("readCache")(function* (cachePath: string) {
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs.readFileString(cachePath).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.undefined),
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new CheckCacheError({
            operation: "readCache",
            reason: "ReadFailed",
            path: cachePath,
            errorCode,
            message: `The check cache at ${cachePath} could not be read (${errorCode ?? "unknown error"}), so every step will run. Fix its permissions or delete it.`,
            cause,
          }),
      ),
    ),
  );

  if (text === undefined) return undefined;
  const parsed = parseJson(text);

  return Result.isSuccess(parsed) && isCacheEntry(parsed.success) ? parsed.success : undefined;
});
