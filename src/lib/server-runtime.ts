import { Effect, Layer, ManagedRuntime } from "effect";
import { FetchHttpClient } from "effect/http";
import { OtlpExporter } from "effect/observability";
import { convexPublicClientLayer } from "@/lib/convex-public-client";
import type { ConvexPublicClient } from "@/lib/convex-public-client";
import type { HostedRequest } from "@/lib/hosted-request";
import { readServerEnv } from "@/lib/server-env";
import { serverErrorFields, writeServerLog } from "@/lib/server-log";
import { lineLoggerLayer } from "@/shared/effect-line-logger";
import { tracingLayer } from "@/shared/effect-tracing";
import type { LogFields } from "@/shared/log-line";

const tracesUrl = readServerEnv("HUIA_OTLP_TRACES_URL");

const serverRuntime = ManagedRuntime.make(
  Layer.mergeAll(
    convexPublicClientLayer,
    lineLoggerLayer(writeServerLog),
    tracingLayer({ url: tracesUrl, serviceName: "huia-web" }).pipe(
      Layer.provide(FetchHttpClient.layer),
    ),
  ),
);

const flushSpans = Effect.flatMap(OtlpExporter.Flusher, ({ flush }) => flush);

/** A request with the pattern of the route that serves it, such as `/api/auth/$`, which names it in the logs. */
export type RoutedRequest = { readonly request: HostedRequest; readonly route: string };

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
  const answer = await serverRuntime.runPromise(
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
      Effect.withSpan(`${request.method} ${route}`, { kind: "server" }),
    ),
  );

  if (tracesUrl !== undefined) request.waitUntil?.(serverRuntime.runPromise(flushSpans));

  return answer;
}
