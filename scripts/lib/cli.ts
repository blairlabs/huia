/// <reference types="node" />

/** Logs an error's message (or raw value) to stderr and terminates the process with exit code `1`. */
export function exitOnError(cause: unknown): never {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exit(1);
}
