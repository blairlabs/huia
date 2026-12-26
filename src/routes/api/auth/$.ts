import { createFileRoute } from "@tanstack/react-router";
import { getRequestIP } from "@tanstack/react-start/server";

async function proxyAuth({ request }: { request: Request }) {
  const { proxyAuthRequest } = await import("@/lib/auth-server");

  return await proxyAuthRequest({ request, route: "/api/auth/$" }, getRequestIP());
}

/** Server catch-all route proxying Better Auth GET and POST requests to Convex. It loads the proxy on its first request, so that the first page request in a new Worker isolate does not load Better Auth with the router. */
export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: proxyAuth,
      POST: proxyAuth,
    },
  },
});
