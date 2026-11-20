import { createFileRoute } from "@tanstack/react-router";
import { proxyConvexSiteRequest } from "@/lib/auth-server";

export const Route = createFileRoute("/api/verification-code")({
  server: {
    handlers: {
      POST: ({ request }) => proxyConvexSiteRequest(request),
    },
  },
});
