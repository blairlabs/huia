import * as Layer from "effect/Layer";
import type { HttpClient } from "effect/http";
import { OtlpExporter, OtlpSerialization, OtlpTracer } from "effect/observability";

/** Where spans go, and the name they are filed under. */
export type TracingSettings = {
  /** OTLP/HTTP traces endpoint, such as `https://otel.example.org/v1/traces`; `undefined` leaves tracing off. */
  readonly url: string | undefined;
  /** Name the collector shows for this process, such as `huia-web`. */
  readonly serviceName: string;
  /** Release the spans come from. */
  readonly serviceVersion?: string | undefined;
};

/** Longest the exporter holds a finished span before sending it. */
const EXPORT_INTERVAL = "5 seconds";

/** Longest a closing runtime waits for its last spans to be sent. */
const SHUTDOWN_TIMEOUT = "2 seconds";

/**
 * Builds the layer that exports every span to an OTLP collector, and the `Flusher` that sends the
 * spans still queued. With no `url` it installs no tracer, and flushing does nothing.
 */
export function tracingLayer({
  url,
  serviceName,
  serviceVersion,
}: TracingSettings): Layer.Layer<OtlpExporter.Flusher, never, HttpClient.HttpClient> {
  if (url === undefined) return OtlpExporter.layerFlusher;

  return OtlpTracer.layer({
    url,
    resource: { serviceName, serviceVersion },
    exportInterval: EXPORT_INTERVAL,
    shutdownTimeout: SHUTDOWN_TIMEOUT,
  }).pipe(Layer.provide(OtlpSerialization.layerJson));
}
