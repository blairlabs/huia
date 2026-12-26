import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { constTrue } from "effect/Function";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientError } from "effect/http";
import type { HttpClientResponse } from "effect/http";
import { OUTBOUND_USER_AGENT } from "@/convex/lib/outboundUserAgent";
import { shouldNeverHappen } from "@/shared/defects";

/** Failure returned when a third party's response body is longer than its reader's byte cap. */
export class ResponseBodyTooLargeError extends Data.TaggedError("ResponseBodyTooLargeError")<{
  readonly operation: "readCappedBytes";
  readonly reason: "TooLarge";
  readonly maxBytes: number;
  readonly message: string;
}> {}

/** Failures an outbound request can end with: the client's own, an over-cap body, or the caller's timeout. */
export type OutboundHttpError =
  | HttpClientError.HttpClientError
  | ResponseBodyTooLargeError
  | Cause.TimeoutError;

/**
 * Why an outbound request failed, for a service's own tagged error.
 *
 * `cause` is the transport or body-read error underneath, never the `HttpClientError`, whose message
 * and JSON carry the request URL.
 */
export type OutboundHttpFailure =
  | { readonly reason: "Timeout" | "Network" | "ReadBody"; readonly cause: unknown }
  | { readonly reason: "HttpStatus"; readonly status: number }
  | { readonly reason: "TooLarge" };

/**
 * `HttpClient` for calls to third parties: `fetch` with Huia's `User-Agent`, and no `b3` or
 * `traceparent` headers, because a trace ID means nothing outside this deployment.
 */
export const outboundHttpClientLayer: Layer.Layer<HttpClient.HttpClient> = Layer.effect(
  HttpClient.HttpClient,
  Effect.map(HttpClient.HttpClient, (client) =>
    client.pipe(
      HttpClient.mapRequest(HttpClientRequest.setHeader("User-Agent", OUTBOUND_USER_AGENT)),
      HttpClient.transform((response) =>
        Effect.provideService(response, HttpClient.TracerPropagationEnabled, false),
      ),
    ),
  ),
).pipe(Layer.provide(FetchHttpClient.layer));

/**
 * Keeps a secret URL path segment, such as a Discord webhook token, out of spans. The client's own
 * span, which records the raw `url.full` and `url.path`, is turned off. Each request runs in a
 * client span whose `url.full` is `redactUrl(request.url)`. The span ends with the response status,
 * or fails with only the failure's `error.type`, because the failure's message holds the URL.
 */
export function withRedactedUrlSpans(
  redactUrl: (url: string) => string,
): <E, R>(client: HttpClient.HttpClient.With<E, R>) => HttpClient.HttpClient.With<E, R> {
  return HttpClient.transform((response, request) =>
    Effect.acquireUseRelease(
      Effect.makeSpan(`http.client ${request.method}`, {
        kind: "client",
        attributes: { "http.request.method": request.method, "url.full": redactUrl(request.url) },
      }),
      () => Effect.provideService(response, HttpClient.TracerDisabledWhen, constTrue),
      (span, exit) =>
        Effect.map(Clock.currentTimeNanos, (endedAt) => {
          if (Exit.isSuccess(exit)) {
            span.attribute("http.response.status_code", exit.value.status);
            span.end(endedAt, Exit.void);

            return;
          }

          const errorType = failureType(exit.cause);

          span.attribute("error.type", errorType);
          span.end(endedAt, Exit.fail(errorType));
        }),
    ),
  );
}

/** Names a failed request's cause without its message: the `HttpClientError` reason, or `Interrupted` or `Defect`. */
function failureType(cause: Cause.Cause<unknown>): string {
  const error = Cause.findErrorOption(cause);

  if (Option.isSome(error)) {
    return HttpClientError.isHttpClientError(error.value) ? error.value.reason._tag : "Failure";
  }

  return Cause.hasInterrupts(cause) ? "Interrupted" : "Defect";
}

/** Body chunks read so far and their total length. */
type ReadChunks = { readonly byteLength: number; readonly chunks: Uint8Array[] };

function responseBodyTooLarge(maxBytes: number): ResponseBodyTooLargeError {
  return new ResponseBodyTooLargeError({
    operation: "readCappedBytes",
    reason: "TooLarge",
    maxBytes,
    message: `Response body is over ${maxBytes} bytes.`,
  });
}

/**
 * Refuses a response whose `Content-Length` is over `maxBytes`, before its body is read. Use it only
 * where the body is not decompressed, because `Content-Length` counts the compressed bytes.
 *
 * @returns Nothing when the header is within the cap, missing or not a whole number, or `ResponseBodyTooLargeError` over the cap.
 */
export function refuseOversizedContentLength(
  response: HttpClientResponse.HttpClientResponse,
  maxBytes: number,
): Effect.Effect<void, ResponseBodyTooLargeError> {
  const header = response.headers["content-length"]?.trim() ?? "";

  return /^\d+$/.test(header) && Number(header) > maxBytes
    ? Effect.fail(responseBodyTooLarge(maxBytes))
    : Effect.void;
}

/**
 * Reads a response body, stopping and cancelling the body once it passes `maxBytes`.
 *
 * @returns The body bytes, `null` for a response without a body, `ResponseBodyTooLargeError` past `maxBytes`, or `HttpClientError` when the body stream fails.
 */
export function readCappedBytes(
  response: HttpClientResponse.HttpClientResponse,
  maxBytes: number,
): Effect.Effect<
  Uint8Array<ArrayBuffer> | null,
  HttpClientError.HttpClientError | ResponseBodyTooLargeError
> {
  return Stream.runFoldEffect(
    response.stream,
    (): ReadChunks => ({ byteLength: 0, chunks: [] }),
    (read, chunk) => {
      const byteLength = read.byteLength + chunk.byteLength;

      if (byteLength > maxBytes) return Effect.fail(responseBodyTooLarge(maxBytes));

      read.chunks.push(chunk);

      return Effect.succeed({ byteLength, chunks: read.chunks });
    },
  ).pipe(
    Effect.map(concatenateChunks),
    Effect.catchReason("HttpClientError", "EmptyBodyError", () => Effect.succeed(null)),
  );
}

function concatenateChunks(read: ReadChunks): Uint8Array<ArrayBuffer> {
  const combined = new Uint8Array(read.byteLength);
  let offset = 0;

  for (const chunk of read.chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return combined;
}

/**
 * Reads a response body as UTF-8 text within the byte cap of `readCappedBytes`. A response without
 * a body reads as empty text, as `Response.text()` does.
 *
 * @returns The body text, `ResponseBodyTooLargeError` past `maxBytes`, or `HttpClientError` when the body stream fails.
 */
export function readCappedText(
  response: HttpClientResponse.HttpClientResponse,
  maxBytes: number,
): Effect.Effect<string, HttpClientError.HttpClientError | ResponseBodyTooLargeError> {
  return Effect.map(readCappedBytes(response, maxBytes), (bytes) =>
    bytes === null ? "" : new TextDecoder().decode(bytes),
  );
}

/**
 * Classifies an outbound request failure, so each service builds its own tagged error from it.
 *
 * @returns `Timeout` for a timed-out request, `Network` when the request could not be sent, `HttpStatus` for a rejected status, `ReadBody` when the body was empty or could not be read, or `TooLarge` past the byte cap.
 * @throws Dies on `InvalidUrlError` and `EncodeError`, because every caller builds its own URL and body.
 */
export function outboundHttpFailure(error: OutboundHttpError): Effect.Effect<OutboundHttpFailure> {
  return Match.valueTags(error, {
    TimeoutError: (timeout) => Effect.succeed({ reason: "Timeout" as const, cause: timeout }),
    ResponseBodyTooLargeError: () => Effect.succeed({ reason: "TooLarge" as const }),
    HttpClientError: ({ reason }) => httpClientFailure(reason),
  });
}

/**
 * Classifies one `HttpClientError` reason. A request that could not be built dies with a defect
 * naming only the reason, because the request URL can hold a secret path segment.
 */
function httpClientFailure(
  reason: HttpClientError.HttpClientErrorReason,
): Effect.Effect<OutboundHttpFailure> {
  const unbuildable = () =>
    Effect.sync(() => shouldNeverHappen(`Outbound request could not be built (${reason._tag})`));

  return Match.valueTags(reason, {
    TransportError: ({ cause }): Effect.Effect<OutboundHttpFailure> =>
      Effect.succeed({ reason: Cause.isTimeoutError(cause) ? "Timeout" : "Network", cause }),
    StatusCodeError: ({ response }): Effect.Effect<OutboundHttpFailure> =>
      Effect.succeed({ reason: "HttpStatus", status: response.status }),
    DecodeError: ({ cause }): Effect.Effect<OutboundHttpFailure> =>
      Effect.succeed({ reason: "ReadBody", cause }),
    EmptyBodyError: ({ cause }): Effect.Effect<OutboundHttpFailure> =>
      Effect.succeed({ reason: "ReadBody", cause }),
    InvalidUrlError: unbuildable,
    EncodeError: unbuildable,
  });
}
