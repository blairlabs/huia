import { Effect, Layer, Logger, ManagedRuntime } from "effect";
import { convexPublicClientLayer } from "@/lib/convex-public-client";
import type { ConvexPublicClient } from "@/lib/convex-public-client";

const serverRuntime = ManagedRuntime.make(
  Layer.merge(
    convexPublicClientLayer,
    Logger.layer([Logger.withLeveledConsole(Logger.formatJson), Logger.tracerLogger]),
  ),
);

/**
 * Runs a server route's Effect program on the shared server runtime and answers each typed
 * failure with the `Response` that `respond` builds, logging failures answered with a 5xx status to stderr.
 *
 * @returns The program's `Response`, or `respond`'s `Response` for a typed failure.
 * @throws Rejects when the program dies with a defect, leaving TanStack Start to answer with 500.
 */
export async function runServerRoute<E>(
  program: Effect.Effect<Response, E, ConvexPublicClient>,
  respond: (error: E) => Response,
): Promise<Response> {
  return await serverRuntime.runPromise(
    program.pipe(
      Effect.catch((cause) => {
        const response = respond(cause);

        if (response.status < 500) return Effect.succeed(response);

        return Effect.as(Effect.logError("Server route failed", cause), response);
      }),
    ),
  );
}
