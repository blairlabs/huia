/// <reference types="node" />
import { Result } from "effect";
import type { FileAccessError } from "./errors.ts";
import { readTextFile, writeTextFile } from "./files.ts";
import { PROGRESS_FILE } from "./paths.ts";

function readFinished(): Result.Result<Set<string>, FileAccessError> {
  return Result.map(
    readTextFile(PROGRESS_FILE),
    (text) =>
      new Set(
        (text ?? "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      ),
  );
}

/**
 * Returns whether `step` has already been recorded as complete in `PROGRESS_FILE`.
 *
 * @returns Whether `step` is recorded, or `FileAccessError` when `PROGRESS_FILE` cannot be read.
 */
export function isFinished(step: string): Result.Result<boolean, FileAccessError> {
  return Result.map(readFinished(), (finished) => finished.has(step));
}

/**
 * Records `step` in `PROGRESS_FILE` as a unique line, writing the file with mode `0o600`.
 *
 * @returns Nothing on success, or `FileAccessError` when `PROGRESS_FILE` cannot be read or written.
 */
export function markFinished(step: string): Result.Result<void, FileAccessError> {
  return Result.flatMap(readFinished(), (finished) => {
    finished.add(step);

    return writeTextFile(PROGRESS_FILE, `${[...finished].join("\n")}\n`, 0o600);
  });
}
