import { Data } from "effect";

/** Convex answers a function that ran and failed with this status (`STATUS_CODE_UDF_FAILED`, which `convex/browser` does not export); every other non-OK status comes from the deployment or a gateway in front of it, and does not say whether the function ran. */
const convexFunctionFailedStatus = 560;

/** Failure thrown when `fetch` to the Convex deployment rejects, so the request may or may not have reached it. */
export class ConvexUnreachable extends Data.TaggedError("ConvexUnreachable")<{
  readonly cause: unknown;
}> {}

/** Failure thrown when the Convex deployment answers with a non-OK HTTP status other than the function-failed one. */
export class ConvexHttpStatus extends Data.TaggedError("ConvexHttpStatus")<{
  readonly status: number;
}> {}

/**
 * Reports whether a `ConvexHttpClient` rejection is one a retry may get past: `fetch` rejected or the deployment answered with a 5xx. Neither says whether the function ran.
 *
 * @returns `true` for `ConvexUnreachable` or a `ConvexHttpStatus` of 500 or more.
 */
export function isConvexUnavailable(cause: unknown): boolean {
  return (
    cause instanceof ConvexUnreachable || (cause instanceof ConvexHttpStatus && cause.status >= 500)
  );
}

/**
 * Wraps `fetch` so `ConvexHttpClient` rethrows a tagged failure instead of replacing an unreachable deployment or an HTTP status with a plain `Error`.
 *
 * The status alone classifies a non-OK response, so its body is cancelled unread and a connection dropped mid-body cannot change the classification.
 *
 * @throws `ConvexUnreachable` when `fetch` rejects, `ConvexHttpStatus` for a non-OK response other than the function-failed status.
 */
export function fetchTaggingConvexFailures(
  fetchConvex: typeof globalThis.fetch,
): typeof globalThis.fetch {
  return async (input, init) => {
    const response = await fetchConvex(input, init).catch((cause: unknown) => {
      throw new ConvexUnreachable({ cause });
    });

    if (!response.ok && response.status !== convexFunctionFailedStatus) {
      void response.body?.cancel().catch(() => undefined);
      throw new ConvexHttpStatus({ status: response.status });
    }

    return response;
  };
}
