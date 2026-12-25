import { Data, Option, Result, Schema } from "effect";
import { clientIp } from "@/lib/client-ip";
import { clientIpHeaderName } from "@/shared/auth";

const AUTH_REQUEST_HEADERS = [
  "authorization",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "user-agent",
];

/** Failure returned when a request body exceeds its byte limit or its stream fails while being read. */
export class RequestBodyError extends Data.TaggedError("RequestBodyError")<{
  readonly operation: "readCappedBody";
  readonly reason: "TooLarge" | "ReadFailed";
  readonly maxBytes: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * Reads a request or response body as UTF-8 text up to `maxBytes`, cancelling the stream once the limit is exceeded.
 *
 * @returns The body text, or `RequestBodyError` with reason `TooLarge` past `maxBytes` or `ReadFailed` when the stream errors.
 */
export async function readCappedBody(
  request: Pick<Request, "body">,
  maxBytes: number,
): Promise<Result.Result<string, RequestBodyError>> {
  const reader = request.body?.getReader();

  if (!reader) return Result.succeed("");

  const decoder = new TextDecoder();
  let body = "";
  let size = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) return Result.succeed(body + decoder.decode());

      size += value.byteLength;

      if (size > maxBytes) {
        await reader.cancel();

        return Result.fail(
          new RequestBodyError({
            operation: "readCappedBody",
            reason: "TooLarge",
            maxBytes,
            message: `Request body is over ${maxBytes} bytes. Send a smaller body.`,
          }),
        );
      }

      body += decoder.decode(value, { stream: true });
    }
  } catch (cause) {
    return Result.fail(
      new RequestBodyError({
        operation: "readCappedBody",
        reason: "ReadFailed",
        maxBytes,
        message: "Request body stream failed before it was read in full. Resend the request.",
        cause,
      }),
    );
  }
}

/** Checks that the request's `Origin` header matches the origin of `appUrl`. */
export function isFromOrigin(request: Request, appUrl: string): boolean {
  return request.headers.get("origin") === new URL(appUrl).origin;
}

/** Builds a JSON upstream request preserving `method` and `body`, setting `accept-encoding: identity`, and attaching the resolved client IP header. */
export function forwardWithClientIp(
  request: Request,
  url: string,
  body: string,
  proxySecret: string | undefined,
  peerAddress: string | undefined,
): Request {
  const ip = clientIp(request, peerAddress);

  const headers = new Headers({
    "content-type": "application/json",
    "accept-encoding": "identity",
  });

  headers.set(clientIpHeaderName(proxySecret), ip ?? "");

  return new Request(url, { method: request.method, headers, body });
}

/** Rewrites an incoming request onto `appUrl` while keeping only allowlisted auth headers and adding the resolved client IP header when available. */
export function atAppOrigin(
  request: Request,
  appUrl: string,
  proxySecret: string | undefined,
  peerAddress: string | undefined,
): Request {
  const url = new URL(request.url);
  const ip = clientIp(request, peerAddress);
  const headers = new Headers();

  for (const name of AUTH_REQUEST_HEADERS) {
    const value = request.headers.get(name);

    if (value !== null) headers.set(name, value);
  }

  if (ip) headers.set(clientIpHeaderName(proxySecret), ip);

  return new Request(new Request(new URL(`${url.pathname}${url.search}`, appUrl), request), {
    headers,
  });
}

const decodeNavigationRedirect = Schema.decodeUnknownOption(
  Schema.Struct({ redirect: Schema.Literal(true), url: Schema.String }),
);

const AUTH_PATH = "/api/auth/";

/** Converts a Better Auth JSON `{ redirect: true, url }` response into a `302` redirect for top-level browser `GET` navigations under `/api/auth/`. */
export async function asNavigationRedirect(
  request: Request,
  response: Response,
): Promise<Response> {
  const navigates =
    request.method === "GET" &&
    request.headers.get("sec-fetch-mode") === "navigate" &&
    new URL(request.url).pathname.startsWith(AUTH_PATH);

  if (!navigates) return response;

  if (!response.headers.get("content-type")?.includes("application/json")) return response;

  const reply = decodeNavigationRedirect(
    await response
      .clone()
      .json()
      .catch(() => null),
  );

  if (Option.isNone(reply)) return response;

  const headers = new Headers(response.headers);

  headers.delete("content-type");
  headers.delete("content-length");
  headers.set("location", reply.value.url);

  return new Response(null, { status: 302, headers });
}
