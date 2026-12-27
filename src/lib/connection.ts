import { Data } from "effect";
import { fetchConvexToken } from "@/lib/convex-token-request";

/** Copy shown when a browser request cannot reach Huia, the one request failure the person can fix. */
export const CONNECTION_FAILED_MESSAGE =
  "Couldn't reach Huia. Check your connection and try again.";

/** Rejection from `fetchOrConnectionFailed` when `fetch` fails before the server answers, other than an abort. */
export class ConnectionFailed extends Data.TaggedError("ConnectionFailed")<{
  readonly operation: "fetch";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * `fetch` for Better Auth clients, marking a network failure so call sites can tell the person to
 * check their connection. On a dashboard page, a Convex token is asked for until the server answers.
 *
 * @throws {ConnectionFailed} When `fetch` rejects with the `TypeError` it uses for network errors.
 * @throws Rethrows any other rejection, including an abort, unchanged.
 */
export async function fetchOrConnectionFailed(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);

  try {
    if (url.endsWith("/convex/token")) return await fetchConvexToken(url, init);

    return await fetch(input, init);
  } catch (cause) {
    if (!(cause instanceof TypeError) || init?.signal?.aborted) throw cause;

    throw new ConnectionFailed({
      operation: "fetch",
      message:
        "The request failed before the server answered, so the browser could not reach it. Retry once the connection is back.",
      cause,
    });
  }
}
