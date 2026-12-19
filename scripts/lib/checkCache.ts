/// <reference types="node" />
import { readFileSync } from "node:fs";
import { Data, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import { errnoCode } from "./errno.ts";

/** Record of the last passing `check:changed` run: the input key it passed for and its printed summary. */
export type CacheEntry = { key: string; summary: ReadonlyArray<string> };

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
    "summary" in value &&
    Array.isArray(value.summary)
  );
}

/**
 * Read the last passing run from the cache file at `cachePath`.
 *
 * @returns The cache entry, `undefined` when the file is missing or its content is not a cache entry (a passing run rewrites it), or `CheckCacheError` when the file exists but cannot be read.
 */
export function readCache(
  cachePath: string,
): Result.Result<CacheEntry | undefined, CheckCacheError> {
  let text: string;

  try {
    text = readFileSync(cachePath, "utf8");
  } catch (cause) {
    const errorCode = errnoCode(cause);

    if (errorCode === "ENOENT") return Result.succeed(undefined);

    return Result.fail(
      new CheckCacheError({
        operation: "readCache",
        reason: "ReadFailed",
        path: cachePath,
        errorCode,
        message: `The check cache at ${cachePath} could not be read (${errorCode ?? "unknown error"}), so every step will run. Fix its permissions or delete it.`,
        cause,
      }),
    );
  }

  const parsed = parseJson(text);

  return Result.succeed(
    Result.isSuccess(parsed) && isCacheEntry(parsed.success) ? parsed.success : undefined,
  );
}
