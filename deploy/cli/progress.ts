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

export function isFinished(step: string): boolean {
  return readFinished().has(step);
}

export function markFinished(step: string): void {
  const finished = readFinished();
  finished.add(step);
  writeFileSync(PROGRESS_FILE, `${[...finished].join("\n")}\n`, { mode: 0o600 });
}
