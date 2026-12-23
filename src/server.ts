import { createServerEntry, createStartHandler } from "@tanstack/react-start/server";
import { renderPage } from "@/lib/render-page";
import { answerThrownError } from "@/lib/server-failures";

/** Imported on the first thrown error, so the router stays in the chunk that Start loads on demand. */
async function loadRouter() {
  const { getRouter } = await import("@/router");

  return getRouter();
}

const serve = createStartHandler(renderPage);

/** Web server entry that TanStack Start runs for every request, logging each unexpected failure once. */
export default createServerEntry({
  fetch: async (request, options) => {
    try {
      return await serve(request, options);
    } catch (cause) {
      return await answerThrownError(request, loadRouter, cause);
    }
  },
});
