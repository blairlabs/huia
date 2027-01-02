import { QueryClient } from "@tanstack/react-query";
import { Data } from "effect";

const queryClient = new QueryClient();
let requests = 0;

/** Failure of a try the server was too busy or too broken to answer. */
class TokenServerUnavailable extends Data.TaggedError("TokenServerUnavailable")<{
  readonly operation: "fetchConvexToken";
  readonly message: string;
}> {}

/** Longest one try may take, because dead Wi-Fi can leave a request open for minutes. */
const TRY_LIMIT_MS = 15_000;

/** Longest pause between tries, so a queue at the door does not wait 30 seconds, Query's default, once the network is back. */
const LONGEST_PAUSE_MS = 10_000;

const isOnDashboard = () => window.location.pathname.startsWith("/dashboard");

/** Ends a request still waiting for an answer, which would otherwise be tried again after a sign-out. */
export function cancelConvexTokenRequest(): void {
  void queryClient.cancelQueries();
}

/**
 * Asks for a Convex token, on a dashboard page until the server answers, because the Convex client
 * takes a missing token to mean that the person signed out. TanStack Query pauses between tries, and
 * makes no more of them while the tab is hidden.
 *
 * @throws {CancelledError} When a newer request replaces this one, so it can't use an older answer.
 * @throws Rethrows the last failure once the page is no longer a dashboard page.
 */
export async function fetchConvexToken(url: string, init?: RequestInit): Promise<Response> {
  cancelConvexTokenRequest();
  requests += 1;
  queryClient.mount();

  try {
    return await queryClient.query({
      queryKey: [requests],
      queryFn: async ({ signal }) => {
        const response = await fetch(url, {
          ...init,
          signal: AbortSignal.any([signal, AbortSignal.timeout(TRY_LIMIT_MS)]),
        });

        if (response.status === 429 || response.status >= 500) {
          throw new TokenServerUnavailable({
            operation: "fetchConvexToken",
            message: `The server answered a Convex token request with ${response.status}.`,
          });
        }

        return response;
      },
      networkMode: "always",
      retry: isOnDashboard,
      retryDelay: (failures) => Math.min(1000 * 2 ** failures, LONGEST_PAUSE_MS),
      gcTime: 0,
    });
  } finally {
    queryClient.unmount();
  }
}
