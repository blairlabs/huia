import type { AnyRouter } from "@tanstack/react-router";
import { handleStartError } from "@tanstack/react-start/server";
import { Data } from "effect";
import { z } from "zod";
import { isUnexpectedError } from "@/lib/errors";
import { serverErrorFields, writeServerLog } from "@/lib/server-log";

function requestFields(request: Request, router: AnyRouter | undefined) {
  const route = router?.getMatchedRoutes(new URL(request.url).pathname)[2];

  return { route: route ? String(route.fullPath) : undefined, method: request.method };
}

/**
 * Logs an error that stopped a page from loading or rendering on the server. A message meant for the
 * visitor, a redirect and a not-found error are expected, so they are not logged.
 */
export function logPageFailure(
  message: "Page could not be loaded" | "Page could not be rendered",
  request: Request,
  router: AnyRouter,
  status: number,
  cause: unknown,
): void {
  if (!isUnexpectedError(cause)) return;

  writeServerLog("error", message, {
    ...requestFields(request, router),
    status,
    ...serverErrorFields(cause),
  });
}

const httpErrorStatus = z.number().int().min(400).max(599);

const errorWithStatus = z.union([
  z.object({ status: httpErrorStatus }),
  z.object({ cause: z.object({ status: httpErrorStatus }) }).transform(({ cause }) => cause),
]);

/** Gives an error the HTTP status TanStack Start answers it with. Start prints an error that has none. */
class RequestFailed extends Data.TaggedError("RequestFailed")<{
  readonly status: number;
  readonly cause: unknown;
}> {}

/**
 * Logs an error that a request threw past its route, and answers it as TanStack Start does. A thrown
 * `Response` is an answer, and a request the client abandoned has no one to answer, so neither is logged.
 * The line has no route when the router itself cannot load.
 *
 * @returns The thrown `Response`, or an error response with the error's own 4xx or 5xx status, or 500.
 */
export async function answerThrownError(
  request: Request,
  loadRouter: () => Promise<AnyRouter>,
  cause: unknown,
): Promise<Response> {
  if (cause instanceof Response) return handleStartError(cause);

  const parsed = errorWithStatus.safeParse(cause);
  const status = parsed.success ? parsed.data.status : 500;
  const abandoned = request.signal.aborted && cause === request.signal.reason;

  if (!abandoned) {
    const router = await loadRouter().catch(() => undefined);

    writeServerLog("error", "Request failed", {
      ...requestFields(request, router),
      status,
      ...serverErrorFields(cause),
    });
  }

  return handleStartError(new RequestFailed({ status, cause }));
}
