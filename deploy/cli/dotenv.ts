/// <reference types="node" />
import path from "node:path";
import { Result } from "effect";
import { DotenvValueError } from "./errors.ts";
import type { FileAccessError } from "./errors.ts";
import { createDirectory, readTextFile, writeTextFile } from "./files.ts";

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
export function readDotenv(file: string): Result.Result<Map<string, string>, FileAccessError> {
  return Result.map(readTextFile(file), (text) =>
    text === undefined ? new Map<string, string>() : parseDotenv(text),
  );
}

/**
 * Merges `changes` into `file` (`undefined` deletes a key), creating parent directories (`0o700`) and writing `file` (`0o600`).
 *
 * @returns Nothing on success, `FileAccessError` when `file` cannot be read, created or written, or `DotenvValueError` when a value cannot be saved.
 */
export function updateDotenv(
  file: string,
  changes: EnvChanges,
): Result.Result<void, FileAccessError | DotenvValueError> {
  return Result.gen(function* () {
    const next = yield* readDotenv(file);

    for (const [name, value] of Object.entries(changes)) {
      if (value === undefined) next.delete(name);
      else next.set(name, value);
    }

    const lines: string[] = [];

    for (const [name, value] of next) lines.push(`${name}=${yield* formatDotenvValue(value)}`);

    yield* createDirectory(path.dirname(file), 0o700);

    return yield* writeTextFile(file, `${lines.join("\n")}\n`, 0o600);
  });
}
