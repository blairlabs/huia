/**
 * Signal a violated internal invariant using only safe diagnostic details.
 *
 * @throws {Error} Always; use only for defects, not expected failures.
 */
export function shouldNeverHappen(message = "Internal invariant violated"): never {
  throw new Error(message);
}

/**
 * Check union exhaustiveness without including the unexpected value in logs.
 *
 * @throws {Error} Always; reaching this branch means the runtime value escaped exhaustive handling.
 */
export function casesHandled(_unexpectedCase: never, message = "Unhandled union case"): never {
  return shouldNeverHappen(message);
}
