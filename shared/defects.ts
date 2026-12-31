/**
 * Signals a violated internal invariant using only safe diagnostic details.
 *
 * @param message - Safe, sentence-case description of what failed for logs and Sentry, starting with a specific literal prefix (for example `"Missing organisation for event"`), not a restatement of the assumed invariant.
 * @param cause - The underlying failure, kept as `Error.cause` for diagnostics and out of the message.
 * @throws {Error} Always; use only for defects, not expected failures.
 */
export function shouldNeverHappen(message = "Internal invariant violated", cause?: unknown): never {
  throw new Error(message, cause === undefined ? undefined : { cause });
}

/**
 * Checks union exhaustiveness without including the unexpected value in logs.
 *
 * @param _unexpectedCase - Value narrowed to `never` once every case is handled.
 * @param message - Safe, sentence-case description of the unexpected branch for logs and Sentry.
 * @throws {Error} Always; reaching this branch means the runtime value escaped exhaustive handling.
 */
export function casesHandled(_unexpectedCase: never, message = "Unhandled union case"): never {
  return shouldNeverHappen(message);
}
