/// <reference types="node" />
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Result } from "effect";
import { FileAccessError, systemErrorCode, systemFailureReason } from "./errors.ts";

const ACTIONS = {
  readFile: "Could not read",
  writeFile: "Could not write",
  createDirectory: "Could not create the directory",
  copyFile: "Could not copy",
  removeDirectory: "Could not remove the directory",
} as const;

const REASONS = {
  NotFound: "it does not exist",
  PermissionDenied: "permission was denied",
  Failed: "the system refused the request",
} as const satisfies Record<FileAccessError["reason"], string>;

function failure(
  operation: FileAccessError["operation"],
  file: string,
  cause: unknown,
  code: string,
): FileAccessError {
  const reason = systemFailureReason(code);

  return new FileAccessError({
    operation,
    reason,
    file,
    message: `${ACTIONS[operation]} ${file} because ${REASONS[reason]} (${code}). Check that the path exists and is writable, then run the command again.`,
    cause,
  });
}

function attempt<A>(
  operation: FileAccessError["operation"],
  file: string,
  action: () => A,
): Result.Result<A, FileAccessError> {
  try {
    return Result.succeed(action());
  } catch (cause) {
    const code = systemErrorCode(cause);

    if (code === undefined) throw cause;

    return Result.fail(failure(operation, file, cause, code));
  }
}

/**
 * Reads `file` as UTF-8, returning `undefined` when it does not exist.
 *
 * @returns The file text, `undefined` when the file does not exist, or `FileAccessError` when it cannot be read.
 */
export function readTextFile(file: string): Result.Result<string | undefined, FileAccessError> {
  const read = attempt("readFile", file, () => readFileSync(file, "utf8"));

  return Result.isFailure(read) && read.failure.reason === "NotFound"
    ? Result.succeed(undefined)
    : read;
}

/**
 * Writes `text` to `file` with permission bits `mode`.
 *
 * @returns Nothing on success, or `FileAccessError` when `file` cannot be written.
 */
export function writeTextFile(
  file: string,
  text: string,
  mode: number,
): Result.Result<void, FileAccessError> {
  return attempt("writeFile", file, () => {
    writeFileSync(file, text, { mode });
  });
}

/**
 * Creates `directory` and any missing parents with permission bits `mode`.
 *
 * @returns Nothing on success, or `FileAccessError` when `directory` cannot be created.
 */
export function createDirectory(
  directory: string,
  mode: number,
): Result.Result<void, FileAccessError> {
  return attempt("createDirectory", directory, () => {
    mkdirSync(directory, { recursive: true, mode });
  });
}

/**
 * Copies the file `from` to `to`, replacing `to`.
 *
 * @returns Nothing on success, or `FileAccessError` naming `from` when the copy fails.
 */
export function copyTextFile(from: string, to: string): Result.Result<void, FileAccessError> {
  return attempt("copyFile", from, () => {
    copyFileSync(from, to);
  });
}

/**
 * Removes `directory` and everything in it, ignoring a directory that does not exist.
 *
 * @returns Nothing on success, or `FileAccessError` when `directory` cannot be removed.
 */
export function removeDirectory(directory: string): Result.Result<void, FileAccessError> {
  return attempt("removeDirectory", directory, () => {
    rmSync(directory, { recursive: true, force: true });
  });
}
