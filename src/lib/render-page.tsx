import {
  createSsrStreamResponse,
  defineHandlerCallback,
  getSsrStatus,
  RouterServer,
  transformReadableStreamWithRouter,
  waitForRequest,
} from "@tanstack/react-router/ssr/server";
import { isbot } from "isbot";
import { renderToReadableStream } from "react-dom/server";
import { logPageFailure } from "@/lib/server-failures";

/**
 * Renders a page on the server as a stream, and logs each error that stopped it from loading or
 * rendering. It does what TanStack Router's `renderRouterToStream` does with `renderToReadableStream`,
 * which prints render errors itself, as text with the raw message, and never prints a loader's error.
 *
 * @throws Rejects when the page shell cannot render, without logging that error; the server entry does.
 */
export const renderPage = defineHandlerCallback(async ({ request, router, responseHeaders }) => {
  const { signal } = request;
  const status = getSsrStatus(router);

  if (status === 500) {
    const failed = router.stores.matches.get().find((match) => match.status === "error");

    logPageFailure("Page could not be loaded", request, router, status, failed?.error);
  }

  const shellErrors: unknown[] = [];
  let shellRendered = false;
  let stopped = false;

  const logRenderError = (cause: unknown) => {
    logPageFailure("Page could not be rendered", request, router, status, cause);
  };

  try {
    signal.throwIfAborted();

    const stream = await renderToReadableStream(<RouterServer router={router} />, {
      signal,
      nonce: router.options.ssr?.nonce,
      progressiveChunkSize: Number.POSITIVE_INFINITY,
      onError: (cause) => {
        if (stopped || signal.aborted) return;

        if (shellRendered) logRenderError(cause);
        else shellErrors.push(cause);
      },
    });

    shellRendered = true;
    shellErrors.forEach(logRenderError);

    const botAbort = isbot(request.headers.get("User-Agent")) ? new AbortController() : undefined;

    const body = transformReadableStreamWithRouter(router, stream, {
      rendererSafePoint: "script-close",
      signal,
      onAbort: (reason) => {
        stopped = true;
        botAbort?.abort(reason);
      },
    });

    if (botAbort) await waitForRequest(stream.allReady, botAbort.signal);

    return createSsrStreamResponse(
      router,
      new Response(body, { status, headers: responseHeaders }),
    );
  } catch (cause) {
    router.serverSsr?.cleanup();

    throw cause;
  }
});
