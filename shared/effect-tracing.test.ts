import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpClient, HttpClientResponse } from "effect/http";
import { OtlpExporter } from "effect/observability";
import { tracingLayer } from "@/shared/effect-tracing";

function collector(posted: string[]): Layer.Layer<HttpClient.HttpClient> {
  return Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        posted.push(request.url);

        return HttpClientResponse.fromWeb(request, new Response("{}"));
      }),
    ),
  );
}

const refund = Effect.fn("runOverflowRefund")(function* () {
  yield* Effect.annotateCurrentSpan("checkoutId", "checkout_1");
});

it.effect("a named function's span is sent to the collector when flushed", () => {
  const posted: string[] = [];

  return Effect.gen(function* () {
    yield* refund();
    yield* (yield* OtlpExporter.Flusher).flush;

    expect(posted).toEqual(["https://otel.example.test/v1/traces"]);
  }).pipe(
    Effect.provide(
      tracingLayer({ url: "https://otel.example.test/v1/traces", serviceName: "huia-test" }).pipe(
        Layer.provide(collector(posted)),
      ),
    ),
  );
});

it.effect("with no endpoint nothing is sent", () => {
  const posted: string[] = [];

  return Effect.gen(function* () {
    yield* refund();
    yield* (yield* OtlpExporter.Flusher).flush;

    expect(posted).toEqual([]);
  }).pipe(
    Effect.provide(
      tracingLayer({ url: undefined, serviceName: "huia-test" }).pipe(
        Layer.provide(collector(posted)),
      ),
    ),
  );
});
