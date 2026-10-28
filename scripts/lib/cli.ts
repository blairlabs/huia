/// <reference types="node" />

/** Prints a failed script's error and exits non-zero. */
export function exitOnError(cause: unknown): never {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exit(1);
}
