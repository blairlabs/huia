import { Context, Data, Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientError, HttpClientResponse } from "effect/http";
import type { AllowlistEndpoint } from "@/convex/lib/allowlist";
import {
  outboundHttpClientLayer,
  outboundHttpFailure,
  readCappedText,
} from "@/convex/lib/outboundHttp";
import type {
  OutboundHttpError,
  OutboundHttpFailure,
  ResponseBodyTooLargeError,
} from "@/convex/lib/outboundHttp";
import { ALLOWLIST_TIMEOUT_MS, allowlistVerdictFromResponse } from "@/shared/allowlist";
import type { AllowlistVerdict } from "@/shared/allowlist";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

/** Largest Allowlist endpoint body read; a verdict is `{ "allowed": true | false }`. */
const MAX_BODY_BYTES = 64 * 1024;

/** Failure returned when the Allowlist endpoint cannot be reached, times out, or its body cannot be read or is too large. */
export class AllowlistRequestError extends Data.TaggedError("AllowlistRequestError")<{
  readonly operation: "requestAllowlist";
  readonly reason: "Timeout" | "Network" | "ReadBody" | "TooLarge";
  readonly message: string;
  readonly cause?: unknown;
}> {}

function failAllowlistRequest(
  error: OutboundHttpError,
): Effect.Effect<never, AllowlistRequestError> {
  return outboundHttpFailure(error).pipe(
    Effect.flatMap((failure) => allowlistRequestFailed(failure)),
  );
}

function allowlistRequestFailed(
  failure: OutboundHttpFailure,
): Effect.Effect<never, AllowlistRequestError> {
  if (failure.reason === "HttpStatus") {
    return Effect.sync(() =>
      shouldNeverHappen("Allowlist requests read every status, so none is rejected"),
    );
  }

  return Effect.fail(
    new AllowlistRequestError({
      operation: "requestAllowlist",
      reason: failure.reason,
      message: `Allowlist request failed (${failure.reason}).`,
      ...("cause" in failure ? { cause: failure.cause } : null),
    }),
  );
}

/**
 * Answers an `AllowlistRequestError` as the `AllowlistVerdict` error an organiser sees and the
 * Allowlist records as its last error.
 *
 * @returns `timed out` for a timeout, `the response was too large` past the body cap, and `couldn't connect` otherwise.
 */
export function allowlistRequestErrorVerdict({
  reason,
}: AllowlistRequestError): AllowlistVerdict & { kind: "error" } {
  switch (reason) {
    case "Timeout":
      return { kind: "error", error: "timed out" };
    case "TooLarge":
      return { kind: "error", error: "the response was too large" };
    case "Network":
    case "ReadBody":
      return { kind: "error", error: "couldn't connect" };
    default:
      return casesHandled(reason);
  }
}

/**
 * Reads the endpoint's `AllowlistVerdict`. Only a 200 body holds a decision, so any other status
 * is answered from the status alone and its body, however large, is never read.
 */
function readVerdict(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<AllowlistVerdict, HttpClientError.HttpClientError | ResponseBodyTooLargeError> {
  if (response.status !== 200) {
    return Effect.succeed(allowlistVerdictFromResponse(response.status, ""));
  }

  return Effect.map(readCappedText(response, MAX_BODY_BYTES), (body) =>
    allowlistVerdictFromResponse(response.status, body),
  );
}

/** Allowlist checks against the Organisation's Allowlist endpoint. */
export interface IAllowlistClient {
  /**
   * Posts an email to the Allowlist endpoint with bearer auth, reading its answer within
   * `ALLOWLIST_TIMEOUT_MS`.
   *
   * @returns The `AllowlistVerdict` parsed from the endpoint's status and body, or `AllowlistRequestError` when the endpoint cannot be reached, times out, or its body cannot be read or is too large.
   * @throws Dies on any other failure, such as a request that cannot be built or a throw while reading the response, so a defect is never reported as an unreachable endpoint.
   */
  readonly check: (
    endpoint: AllowlistEndpoint,
    email: string,
  ) => Effect.Effect<AllowlistVerdict, AllowlistRequestError>;
}

/** Effect service that checks emails against the Organisation's Allowlist endpoint for Convex actions. */
export class AllowlistClient extends Context.Service<AllowlistClient, IAllowlistClient>()(
  "huia/AllowlistClient",
) {}

/**
 * Builds the `AllowlistClient` service on `HttpClient`. Redirects are not followed, the timeout
 * covers the body read, and each request is scoped so its response is released on every exit.
 */
export const makeAllowlistClient = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);

  return AllowlistClient.of({
    check: Effect.fn("AllowlistClient.check")(function* (
      endpoint: AllowlistEndpoint,
      email: string,
    ) {
      return yield* client
        .execute(
          HttpClientRequest.post(endpoint.url).pipe(
            HttpClientRequest.bearerToken(endpoint.secret),
            HttpClientRequest.bodyJsonUnsafe({ email }),
          ),
        )
        .pipe(
          Effect.flatMap(readVerdict),
          Effect.scoped,
          Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
          Effect.timeout(ALLOWLIST_TIMEOUT_MS),
          Effect.catchTags({
            HttpClientError: failAllowlistRequest,
            ResponseBodyTooLargeError: failAllowlistRequest,
            TimeoutError: failAllowlistRequest,
          }),
        );
    }),
  });
});

/** `AllowlistClient` Layer built by `makeAllowlistClient`; it needs an `HttpClient`. */
export const allowlistClientLayerWithoutDependencies = Layer.effect(
  AllowlistClient,
  makeAllowlistClient,
);

/** Production `AllowlistClient` Layer on the outbound `HttpClient`. */
export const allowlistClientLayer = allowlistClientLayerWithoutDependencies.pipe(
  Layer.provide(outboundHttpClientLayer),
);

/** Domain whose emails the test `AllowlistClient` refuses. */
const TEST_REFUSED_DOMAIN = "@refused.example";

/** `AllowlistClient` Layer that allows every email except those at `refused.example`, with no network. */
export const allowlistClientTestLayer = Layer.succeed(AllowlistClient, {
  check: (_endpoint, email) =>
    Effect.succeed(
      email.toLowerCase().endsWith(TEST_REFUSED_DOMAIN)
        ? { kind: "not-allowed" }
        : { kind: "allowed" },
    ),
});
