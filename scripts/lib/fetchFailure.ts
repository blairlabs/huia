import { errnoCode } from "./errno.ts";

/**
 * Tell whether a rejected `fetch` means the request could not get an HTTP response (refused, reset, closed, non-HTTP reply, or timed out).
 *
 * A `TypeError` without a `cause` (such as an unsendable header) and a `TypeError` caused by an invalid URL are defects, not network failures.
 */
export function isNetworkFailure(cause: unknown): boolean {
  if (cause instanceof DOMException) return cause.name === "TimeoutError";

  return (
    cause instanceof TypeError &&
    cause.cause !== undefined &&
    errnoCode(cause.cause) !== "ERR_INVALID_URL"
  );
}
