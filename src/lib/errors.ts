import { isNotFound, isRedirect } from "@tanstack/react-router";
import { convexErrorMessage } from "@/shared/convex-error";

const CONVEX_FUNCTION = /\[CONVEX [AMQ]\(([^)\s]+)\)\]/;

/** Returns `true` when `cause` carries structured Convex validation/error data or an extractable `Uncaught ConvexError:` message. */
export function isUserFacingConvexError(cause: unknown) {
  return convexErrorMessage(cause) !== null;
}

/** Returns `true` when `cause` is neither a user-facing Convex error nor a router `notFound` or `redirect` control-flow error. */
export function isUnexpectedError(cause: unknown): boolean {
  return !isUserFacingConvexError(cause) && !isNotFound(cause) && !isRedirect(cause);
}

/** Extracts the `[CONVEX ...]` function identifier from an `Error` message, or `undefined` if `cause` is not a matching Convex error. */
export function convexFunctionName(cause: unknown): string | undefined {
  return cause instanceof Error ? CONVEX_FUNCTION.exec(cause.message)?.[1] : undefined;
}

/** Returns the user-facing Convex error message from `cause`, falling back to `fallback` when none can be extracted. */
export function getUserErrorMessage(cause: unknown, fallback: string) {
  return convexErrorMessage(cause) ?? fallback;
}
