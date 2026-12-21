import { Effect, FileSystem, Path, Result } from "effect";
import { DotenvValueError, failFileAccess } from "./errors.ts";

/** Partial map of environment variable names to values, where `undefined` removes or skips the entry. */
export type EnvChanges = Readonly<Partial<Record<string, string>>>;

/** Parses `KEY=VALUE` lines with uppercase names into a map, unwrapping matching single or double quotes. */
export function parseDotenv(text: string): Map<string, string> {
  const values = new Map<string, string>();

  for (const line of text.split("\n")) {
    const match = /^([A-Z][A-Z\d_]*)=(.*)$/.exec(line.trim());

    if (!match) continue;

    const raw = match[2];
    const quoted = /^'(.*)'$/.exec(raw) ?? /^"(.*)"$/.exec(raw);
    values.set(match[1], quoted ? quoted[1] : raw);
  }

  return values;
}

/**
 * Formats a `.env` value with minimal quoting, failing for newlines or a single quote combined with `"`, `$`, `\` or `` ` ``.
 *
 * @returns The value ready to write after `KEY=`, or `DotenvValueError` when it contains a newline or cannot be quoted safely.
 */
export function formatDotenvValue(value: string): Result.Result<string, DotenvValueError> {
  if (/[\n\r]/.test(value)) {
    return Result.fail(
      new DotenvValueError({
        operation: "formatDotenvValue",
        reason: "ContainsNewline",
        message:
          "Values in .env files cannot contain newlines. Remove the line break from the value and try again.",
      }),
    );
  }

  if (/^[\w@%+=:,./-]*$/.test(value)) return Result.succeed(value);

  if (!value.includes("'")) return Result.succeed(`'${value}'`);

  if (!/["$\\`]/.test(value)) return Result.succeed(`"${value}"`);

  return Result.fail(
    new DotenvValueError({
      operation: "formatDotenvValue",
      reason: "UnquotableValue",
      message:
        "A value with a single quote and also a double quote, $, \\ or ` cannot be saved. Use a value without that combination and try again.",
    }),
  );
}

/**
 * Reads and parses a `.env` file, returning an empty map when `file` does not exist.
 *
 * @returns The parsed values, an empty map when `file` does not exist, or `FileAccessError` when it cannot be read.
 */
export const readDotenv = Effect.fn(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs.readFileString(file).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")),
    Effect.catchTag("PlatformError", failFileAccess("readFile", file)),
  );

  return parseDotenv(text);
});

/**
 * Merges `changes` into `file` (`undefined` deletes a key), creating parent directories (`0o700`) and writing `file` (`0o600`).
 *
 * Uninterruptible, because an interrupted write would leave `file` truncated.
 *
 * @returns Nothing on success, `FileAccessError` when `file` cannot be read, created or written, or `DotenvValueError` when a value cannot be saved.
 */
export const updateDotenv = Effect.fn(function* (file: string, changes: EnvChanges) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const next = yield* readDotenv(file);

  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) next.delete(name);
    else next.set(name, value);
  }

  const lines: string[] = [];

  for (const [name, value] of next) {
    lines.push(`${name}=${yield* Effect.fromResult(formatDotenvValue(value))}`);
  }

  const directory = path.dirname(file);

  yield* fs
    .makeDirectory(directory, { recursive: true, mode: 0o700 })
    .pipe(Effect.catchTag("PlatformError", failFileAccess("createDirectory", directory)));
  yield* fs
    .writeFileString(file, `${lines.join("\n")}\n`, { mode: 0o600 })
    .pipe(Effect.catchTag("PlatformError", failFileAccess("writeFile", file)));
}, Effect.uninterruptible);
