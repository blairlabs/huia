/**
 * Signal a violated internal invariant using only safe diagnostic details.
 *
 * @param message - A safe description of the broken invariant.
 * @param cause - The underlying failure, kept as `Error.cause` for diagnostics and out of the message.
 * @throws {Error} Always; use only for defects, not expected failures.
 */
export function shouldNeverHappen(message = "Internal invariant violated", cause?: unknown): never {
  throw new Error(message, cause === undefined ? undefined : { cause });
}

/**
 * Check union exhaustiveness without including the unexpected value in logs.
 *
 * @throws {Error} Always; reaching this branch means the runtime value escaped exhaustive handling.
 */
export function casesHandled(_unexpectedCase: never, message = "Unhandled union case"): never {
  return shouldNeverHappen(message);
}
