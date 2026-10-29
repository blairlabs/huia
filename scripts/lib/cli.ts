/// <reference types="node" />

export function exitOnError(cause: unknown): never {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exit(1);
}
