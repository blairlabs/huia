/// <reference types="node" />

/** Prints a failed script's error and exits non-zero. */
export function exitOnError(error: unknown): never {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
