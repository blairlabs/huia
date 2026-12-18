import { createFileRoute } from "@tanstack/react-router";
import { proxyAuthRequest } from "@/lib/auth-server";

/** Server catch-all route proxying Better Auth GET and POST requests to Convex. */
export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => proxyAuthRequest(request),
      POST: ({ request }) => proxyAuthRequest(request),
    },
  },
});
