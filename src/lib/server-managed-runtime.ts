import { Effect, Layer, ManagedRuntime } from "effect";
import { FetchHttpClient } from "effect/http";
import { OtlpExporter } from "effect/observability";
import { convexPublicClientLayer } from "@/lib/convex-public-client";
import type { HostedRequest } from "@/lib/hosted-request";
import { readServerEnv } from "@/lib/server-env";
import { writeServerLog } from "@/lib/server-log";
import { lineLoggerLayer } from "@/shared/effect-line-logger";
import { tracingLayer } from "@/shared/effect-tracing";

const tracesUrl = readServerEnv("HUIA_OTLP_TRACES_URL");

/** Runtime shared by every server route: the public Convex client, line logging and OTLP tracing. */
export const serverRuntime = ManagedRuntime.make(
  Layer.mergeAll(
    convexPublicClientLayer,
    lineLoggerLayer(writeServerLog),
    tracingLayer({ url: tracesUrl, serviceName: "huia-web" }).pipe(
      Layer.provide(FetchHttpClient.layer),
    ),
  ),
);

const flushSpans = Effect.flatMap(OtlpExporter.Flusher, ({ flush }) => flush);

/** Sends the spans that `request` recorded once its answer is sent, when tracing is configured. */
export function flushSpansAfterAnswer(request: HostedRequest): void {
  if (tracesUrl !== undefined) request.waitUntil?.(serverRuntime.runPromise(flushSpans));
}
