import { Effect, Layer, ManagedRuntime } from "effect";
import { convexPublicClientLayer } from "@/lib/convex-public-client";
import type { ConvexPublicClient } from "@/lib/convex-public-client";
import { serverErrorFields, writeServerLog } from "@/lib/server-log";
import { lineLoggerLayer } from "@/shared/effect-line-logger";
import type { LogFields } from "@/shared/log-line";

const serverRuntime = ManagedRuntime.make(
  Layer.merge(convexPublicClientLayer, lineLoggerLayer(writeServerLog)),
);

/** A request with the pattern of the route that serves it, such as `/api/auth/$`, which names it in the logs. */
export type RoutedRequest = { readonly request: Request; readonly route: string };

/** Shape of a typed failure a server route's program may end with. */
type RouteFailure = {
  readonly _tag: string;
  readonly operation?: string;
  readonly reason?: string;
  readonly functionName?: string;
};

/**
 * Runs a server route's Effect program on the shared server runtime and answers each typed
 * failure with the `Response` that `respond` builds, logging failures answered with a 5xx status.
 *
 * @returns The program's `Response`, or `respond`'s `Response` for a typed failure.
 * @throws Rejects when the program dies with a defect, leaving the server entry to log it and answer with 500.
 */
export async function runServerRoute<E extends RouteFailure>(
  { request, route }: RoutedRequest,
  program: Effect.Effect<Response, E, ConvexPublicClient>,
  respond: (error: E) => Response,
): Promise<Response> {
  return await serverRuntime.runPromise(
    program.pipe(
      Effect.catch((cause) => {
        const response = respond(cause);

        if (response.status < 500) return Effect.succeed(response);

        return Effect.logError("Server route failed", {
          route,
          method: request.method,
          status: response.status,
          errorTag: cause._tag,
          operation: cause.operation,
          reason: cause.reason,
          functionName: cause.functionName,
          ...serverErrorFields(cause),
        } satisfies LogFields).pipe(Effect.as(response));
      }),
    ),
  );
}
