/// <reference types="node" />
import { Result } from "effect";
import { shouldNeverHappen } from "../../shared/defects.ts";
import { HttpRequestError } from "./errors.ts";
import { liftAsyncResult } from "./lift.ts";

/** HTTP response whose body has been read and parsed as JSON. */
export type JsonResponse = {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: Headers;
  readonly body: unknown;
};

const PRINTABLE_ASCII = /^[\u0021-\u007E]+$/;

/**
 * Checks that `credential` can be sent in an HTTP header: non-empty printable ASCII with no spaces.
 *
 * @returns Whether `credential` is safe to put in an `Authorization` header.
 */
export function isHeaderSafeCredential(credential: string): boolean {
  return PRINTABLE_ASCII.test(credential);
}

function isNetworkFailure(cause: unknown): boolean {
  if (cause instanceof DOMException)
    return cause.name === "TimeoutError" || cause.name === "AbortError";

  return cause instanceof TypeError && cause.cause !== undefined;
}

function failureOf(
  operation: HttpRequestError["operation"],
  cause: unknown,
  request: RequestInit,
  host: string,
  status: number | null,
): HttpRequestError {
  if (cause instanceof SyntaxError) {
    return new HttpRequestError({
      operation,
      reason: "InvalidJson",
      host,
      status,
      message: `${host} answered with something that is not JSON (HTTP ${status}). Try again later.`,
      cause,
    });
  }

  if (cause instanceof TypeError && !isNetworkFailure(cause)) {
    return shouldNeverHappen(
      `The ${request.method ?? "GET"} request to ${host} could not be built.`,
      cause,
    );
  }

  if (!isNetworkFailure(cause)) throw cause;

  return new HttpRequestError({
    operation,
    reason: "Unreachable",
    host,
    status,
    message: `Could not reach ${host}. Check this machine's network connection, then try again.`,
    cause,
  });
}

/**
 * Sends `request` to `url` and parses the response body as JSON.
 *
 * A non-2xx answer whose body is not JSON still returns its status, with `body` undefined, so callers can report the status.
 *
 * @returns The status, headers and parsed body, or `HttpRequestError` when the host cannot be reached or a 2xx body is not JSON.
 * @throws {Error} When the request is malformed, such as a header value with forbidden characters. The message names only the method and host, and the original error is its `cause`.
 */
export async function fetchJson(
  url: URL | string,
  request: RequestInit,
): Promise<Result.Result<JsonResponse, HttpRequestError>> {
  const host = new URL(url).host;
  let status: number | null = null;

  try {
    const response = await fetch(url, request);
    status = response.status;

    let body: unknown;

    try {
      body = await response.json();
    } catch (cause) {
      if (!(cause instanceof SyntaxError) || response.ok) throw cause;
    }

    return Result.succeed({ status, ok: response.ok, headers: response.headers, body });
  } catch (cause) {
    return Result.fail(failureOf("fetchJson", cause, request, host, status));
  }
}

async function fetchStatusResult(
  url: URL | string,
  request: RequestInit,
): Promise<Result.Result<{ status: number; ok: boolean }, HttpRequestError>> {
  const host = new URL(url).host;

  try {
    const response = await fetch(url, request);

    await response.body?.cancel();

    return Result.succeed({ status: response.status, ok: response.ok });
  } catch (cause) {
    return Result.fail(failureOf("fetchStatus", cause, request, host, null));
  }
}

/**
 * Sends `request` to `url` and reports only the status, without reading the body.
 *
 * @returns The status and whether it is 2xx, or `HttpRequestError` when the host cannot be reached.
 * @throws {Error} When the request is malformed, such as a header value with forbidden characters. The message names only the method and host, and the original error is its `cause`.
 */
export const fetchStatus = liftAsyncResult(fetchStatusResult);
