/// <reference types="node" />
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { PROGRESS_FILE } from "./paths.ts";

function readFinished(): Set<string> {
  if (!existsSync(PROGRESS_FILE)) return new Set();

  return new Set(
    readFileSync(PROGRESS_FILE, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

/** Returns whether `step` has already been recorded as complete in `PROGRESS_FILE`. */
export function isFinished(step: string): boolean {
  return readFinished().has(step);
}

/** Records `step` in `PROGRESS_FILE` as a unique line, writing the file with mode `0o600`. */
export function markFinished(step: string): void {
  const finished = readFinished();
  finished.add(step);
  writeFileSync(PROGRESS_FILE, `${[...finished].join("\n")}\n`, { mode: 0o600 });
}
