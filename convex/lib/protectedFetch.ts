"use node";

import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { Context, Data, Effect, Layer } from "effect";
import { constTrue } from "effect/Function";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import type { Headers, HttpClientError, HttpClientResponse } from "effect/http";
import { z } from "zod";
import {
  outboundHttpFailure,
  readCappedBytes,
  refuseOversizedContentLength,
} from "@/convex/lib/outboundHttp";
import type { OutboundHttpFailure, ResponseBodyTooLargeError } from "@/convex/lib/outboundHttp";
import { fetchProtectedHttpsResource } from "@/convex/lib/protectedHttpsTransport";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

/** A bounded HTTPS request for `ProtectedFetch`. */
export type ProtectedFetchRequest = {
  readonly url: string;
  readonly method: "GET" | "HEAD";
  readonly headers: Headers.Input;
  readonly maxBytes: number;
  /** Deadline for the whole request, from the DNS lookup to the last body byte. */
  readonly timeoutMs: number;
  /** Decides from the status and headers whether to read the body; every `GET` body is read without it. */
  readonly shouldReadBody?: (response: ProtectedFetchResponseHead) => boolean;
};

/** Status and headers of a protected response. */
export type ProtectedFetchResponseHead = {
  readonly status: number;
  readonly headers: Headers.Headers;
};

/** A protected response; `body` is `null` when it had none or it was not read. */
export type ProtectedFetchResponse = ProtectedFetchResponseHead & {
  readonly body: Uint8Array<ArrayBuffer> | null;
};

/**
 * Failure returned when a protected HTTPS request is refused, fails, times out or answers with too large a body.
 *
 * `code` is the transport's or Node's own error code, which Better Auth's CIMD plugin reads to tell transient failures apart.
 */
export class ProtectedFetchError extends Data.TaggedError("ProtectedFetchError")<{
  readonly operation: "request";
  readonly reason:
    | "AddressRefused"
    | "HostUnresolved"
    | "LookupLimit"
    | "Timeout"
    | "Network"
    | "ReadBody"
    | "TooLarge";
  readonly code: string | null;
  readonly message: string;
  readonly cause?: unknown;
}> {}

const coded = z.object({ code: z.string() });

/** Names why the transport refused or failed a request, or `null` for any other network failure. */
function transportFailureReason(
  { code, message, name }: { code: string | null; message: string; name: string | null },
  deadline: AbortSignal,
): "AddressRefused" | "HostUnresolved" | "LookupLimit" | "Timeout" | null {
  switch (code) {
    case "ERR_CIMD_REQUEST_ABORTED":
    case "ERR_CIMD_DNS_LOOKUP_ABORTED":
      return "Timeout";
    case "ERR_CIMD_DNS_LOOKUP_LIMIT":
      return "LookupLimit";
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "HostUnresolved";
    case null:
      if (deadline.aborted || name === "TimeoutError" || name === "AbortError") return "Timeout";
      break;
    default:
      break;
  }

  if (message.includes("public-routable")) return "AddressRefused";

  return message.includes("no DNS addresses") ? "HostUnresolved" : null;
}

/**
 * Builds the service's error from a classified failure. The deadline ends a body read by resetting
 * its connection, so the cause of a body failure past the deadline is the deadline.
 */
function protectedFetchFailed(
  failure: OutboundHttpFailure,
  { maxBytes }: ProtectedFetchRequest,
  deadline: AbortSignal,
): ProtectedFetchError {
  switch (failure.reason) {
    case "TooLarge":
      return new ProtectedFetchError({
        operation: "request",
        reason: "TooLarge",
        code: null,
        message: `The response is larger than ${maxBytes} bytes`,
      });
    case "Timeout":
    case "Network":
    case "ReadBody": {
      const cause: unknown =
        failure.reason === "ReadBody" && deadline.aborted ? deadline.reason : failure.cause;

      const error = cause instanceof Error ? cause : null;
      const code = coded.safeParse(cause).data?.code ?? null;
      const message = error?.message ?? "The HTTPS fetch failed";

      return new ProtectedFetchError({
        operation: "request",
        reason:
          transportFailureReason({ code, message, name: error?.name ?? null }, deadline) ??
          failure.reason,
        code,
        message,
        cause,
      });
    }

    case "HttpStatus":
      return shouldNeverHappen("ProtectedFetch rejected a response by its status");
    default:
      return casesHandled(failure, "Unknown protected fetch failure");
  }
}

/** SSRF-protected HTTPS requests for the Node runtime. */
export interface IProtectedFetch {
  /**
   * Requests an absolute HTTPS URL from public addresses only, without following redirects.
   *
   * @returns The response with any status, or `ProtectedFetchError` when the address is refused, the request fails or passes its deadline, or the body is over `maxBytes`.
   */
  readonly request: (
    request: ProtectedFetchRequest,
  ) => Effect.Effect<ProtectedFetchResponse, ProtectedFetchError>;
}

/** Effect service for HTTPS requests to URLs that people or OAuth clients supply. */
export class ProtectedFetch extends Context.Service<ProtectedFetch, IProtectedFetch>()(
  "huia/ProtectedFetch",
) {}

/**
 * Joins `deadline` to the client's own signal, so the transport itself ends an overdue request.
 * `Effect.timeout` would interrupt the request and drop the transport's error code, which CIMD needs.
 */
function fetchUntil(
  transport: ClientMetadataResourceFetch,
  deadline: AbortSignal,
): typeof globalThis.fetch {
  return async (input, init) =>
    await transport(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
    });
}

type ProtectedHttpError = HttpClientError.HttpClientError | ResponseBodyTooLargeError;

function readProtectedResponse(
  response: HttpClientResponse.HttpClientResponse,
  { method, maxBytes, shouldReadBody }: ProtectedFetchRequest,
): Effect.Effect<ProtectedFetchResponse, ProtectedHttpError> {
  const head = { status: response.status, headers: response.headers };

  if (method === "HEAD" || shouldReadBody?.(head) === false) {
    return Effect.succeed({ ...head, body: null });
  }

  return refuseOversizedContentLength(response, maxBytes).pipe(
    Effect.andThen(readCappedBytes(response, maxBytes)),
    Effect.map((body) => ({ ...head, body })),
  );
}

/**
 * Builds the `ProtectedFetch` service on an `HttpClient` that sends every request through
 * `transport`, which owns the address checks and pinning. The client is built here rather than
 * required, so no wiring can hand this service a client that skips the transport. Each request is
 * scoped, so its connection is closed on every exit, including when its body is never read. The
 * client's own span is off, because it records the URL, which can be a signed image link.
 */
export const makeProtectedFetch = (transport: ClientMetadataResourceFetch) =>
  Effect.gen(function* () {
    const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);

    return ProtectedFetch.of({
      request: Effect.fn("ProtectedFetch.request")(function* (request: ProtectedFetchRequest) {
        const deadline = AbortSignal.timeout(request.timeoutMs);

        const fail = (error: ProtectedHttpError) =>
          outboundHttpFailure(error).pipe(
            Effect.flatMap((failure) =>
              Effect.fail(protectedFetchFailed(failure, request, deadline)),
            ),
          );

        return yield* client
          .execute(
            HttpClientRequest.make(request.method)(request.url, { headers: request.headers }),
          )
          .pipe(
            Effect.flatMap((response) => readProtectedResponse(response, request)),
            Effect.scoped,
            Effect.provideService(FetchHttpClient.Fetch, fetchUntil(transport, deadline)),
            Effect.provideService(HttpClient.TracerDisabledWhen, constTrue),
            Effect.catchTags({
              HttpClientError: fail,
              ResponseBodyTooLargeError: fail,
            }),
          );
      }),
    });
  }).pipe(Effect.provide(FetchHttpClient.layer));

/** `ProtectedFetch` Layer on the address-checked, pinned Node transport. */
export const protectedFetchLayerWithoutDependencies = Layer.effect(
  ProtectedFetch,
  makeProtectedFetch(fetchProtectedHttpsResource),
);

/**
 * Production `ProtectedFetch` Layer. Programs provide it themselves: `runConvexAction` also serves
 * Convex's default runtime, which cannot load the Node transport.
 */
export const protectedFetchLayer = protectedFetchLayerWithoutDependencies;

/** `ProtectedFetch` Layer that serves one OAuth client metadata document and answers 404 for any other URL, with no network. */
export const protectedFetchTestLayer = Layer.effect(
  ProtectedFetch,
  makeProtectedFetch((input) => {
    const { url } = new Request(input);

    return url === "https://client.example/oauth/client.json"
      ? Response.json({ client_id: url })
      : new Response(null, { status: 404 });
  }),
);
