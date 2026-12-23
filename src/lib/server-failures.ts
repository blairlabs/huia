import type { AnyRouter } from "@tanstack/react-router";
import { handleStartError } from "@tanstack/react-start/server";
import { Predicate } from "effect";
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

const statusValue = z.union([z.string(), z.number()]).optional().catch(undefined);
const statusHolder = z.object({ status: statusValue, statusCode: statusValue }).catch({});
const errorWithCause = z.object({ cause: z.unknown() }).catch({ cause: undefined });
const httpErrorStatus = z.coerce.number().int().min(400).max(599).catch(500);

/** Reads the HTTP status TanStack Start answers an error with: its own `status` or `statusCode`, then its cause's, or 500. */
function thrownErrorStatus(cause: unknown): number {
  const own = statusHolder.parse(cause);
  const inherited = statusHolder.parse(errorWithCause.parse(cause).cause);

  return httpErrorStatus.parse(
    own.status ?? own.statusCode ?? inherited.status ?? inherited.statusCode,
  );
}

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

  const status = thrownErrorStatus(cause);
  const abandoned = request.signal.aborted && cause === request.signal.reason;

  if (!abandoned) {
    const router = await loadRouter().catch(() => undefined);

    writeServerLog("error", "Request failed", {
      ...requestFields(request, router),
      status,
      ...serverErrorFields(cause),
    });
  }

  /** Start prints an error that has no status, so it gets the same error with one. */
  return handleStartError(
    Object.create(Predicate.isObjectOrArray(cause) ? cause : {}, { status: { value: status } }),
  );
}
