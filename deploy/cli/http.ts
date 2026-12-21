import { Effect, Redacted, Result } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { Headers } from "effect/http";
import { outboundHttpFailure, readCappedText } from "../../convex/lib/outboundHttp.ts";
import type { OutboundHttpError } from "../../convex/lib/outboundHttp.ts";
import { parseJson } from "../../shared/json.ts";
import { HttpRequestError } from "./errors.ts";

/** HTTP response whose body has been read and parsed as JSON. */
export type JsonResponse = {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: Headers.Headers;
  readonly body: unknown;
};

/** Largest JSON body read; a full page of Stripe webhook endpoints, the longest answer, is under a megabyte. */
const MAX_BODY_MEBIBYTES = 8;

const STATUS_TIMEOUT = "10 seconds";

const PRINTABLE_ASCII = /^[\u0021-\u007E]+$/;

/**
 * Checks that `credential` can be sent in an HTTP header: non-empty printable ASCII with no spaces.
 *
 * @returns Whether `credential` is safe to put in an `Authorization` header.
 */
export function isHeaderSafeCredential(credential: Redacted.Redacted): boolean {
  return PRINTABLE_ASCII.test(Redacted.value(credential));
}

function isOk(status: number): boolean {
  return status >= 200 && status < 300;
}

function failRequest(
  operation: HttpRequestError["operation"],
  host: string,
  status: number | null = null,
) {
  return (error: OutboundHttpError): Effect.Effect<never, HttpRequestError> =>
    Effect.flatMap(outboundHttpFailure(error), (failure) =>
      Effect.fail(
        failure.reason === "TooLarge"
          ? new HttpRequestError({
              operation,
              reason: "TooLarge",
              host,
              status,
              message: `${host} answered with more than ${MAX_BODY_MEBIBYTES} MiB (HTTP ${status}). Try again later.`,
              cause: null,
            })
          : new HttpRequestError({
              operation,
              reason: "Unreachable",
              host,
              status,
              message: `Could not reach ${host}. Check this machine's network connection, then try again.`,
              cause: "cause" in failure ? failure.cause : null,
            }),
      ),
    );
}

/**
 * Builds `request` as the platform would before sending it, so a request that cannot be built is told apart from one that cannot reach its host: `fetch` rejects with a `TypeError` for both.
 *
 * @returns The request's host.
 * @throws Dies when the request is malformed. The platform's own error is left out, because it can quote a header value.
 */
function requestHost({ method, url, headers }: HttpClientRequest.HttpClientRequest) {
  const { host, protocol } = new URL(url);

  return Effect.try({
    try: () => new Request(url, { method, headers }),
    catch: () => undefined,
  }).pipe(
    Effect.filterOrFail(() => protocol === "http:" || protocol === "https:"),
    Effect.mapError(() => new Error(`The ${method} request to ${host} could not be built.`)),
    Effect.orDie,
    Effect.as(host),
  );
}

/**
 * Sends `request` and parses the response body as JSON.
 *
 * A non-2xx answer whose body is not JSON still returns its status, with `body` undefined, so callers can report the status. An `InvalidJson` failure leaves out the parser's error, because it can quote a token from the body.
 *
 * @returns The status, headers and parsed body, or `HttpRequestError` when the host cannot be reached, its body is too large, or a 2xx body is not JSON.
 * @throws Dies when the request is malformed, such as a header value with forbidden characters. The message names only the method and host.
 */
export const fetchJson = Effect.fn("fetchJson")(function* (
  request: HttpClientRequest.HttpClientRequest,
) {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);
  const host = yield* requestHost(request);

  const response = yield* client
    .execute(request)
    .pipe(Effect.catchTag("HttpClientError", failRequest("fetchJson", host)));

  const { status, headers } = response;
  const failBody = failRequest("fetchJson", host, status);

  const text = yield* readCappedText(response, MAX_BODY_MEBIBYTES * 1024 * 1024).pipe(
    Effect.catchTags({ HttpClientError: failBody, ResponseBodyTooLargeError: failBody }),
  );

  const ok = isOk(status);
  const json = parseJson(text);

  if (ok && Result.isFailure(json)) {
    return yield* new HttpRequestError({
      operation: "fetchJson",
      reason: "InvalidJson",
      host,
      status,
      message: `${host} answered with something that is not JSON (HTTP ${status}). Try again later.`,
      cause: null,
    });
  }

  const answer: JsonResponse = { status, ok, headers, body: Result.getOrUndefined(json) };

  return answer;
}, Effect.scoped);

/**
 * Sends a GET request to `url` and reports only the status, without reading the body, waiting up to 10 seconds.
 *
 * @returns The status and whether it is 2xx, or `HttpRequestError` when the host cannot be reached in time.
 * @throws Dies when the request is malformed. The message names only the method and host.
 */
export const fetchStatus = Effect.fn("fetchStatus")(function* (url: URL) {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);
  const request = HttpClientRequest.get(url);
  const fail = failRequest("fetchStatus", yield* requestHost(request));

  const { status } = yield* client
    .execute(request)
    .pipe(
      Effect.timeout(STATUS_TIMEOUT),
      Effect.catchTags({ HttpClientError: fail, TimeoutError: fail }),
    );

  return { status, ok: isOk(status) };
}, Effect.scoped);
