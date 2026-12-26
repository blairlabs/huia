import { createFileRoute } from "@tanstack/react-router";
import { getRequestIP } from "@tanstack/react-start/server";

/** Server POST route proxying public Verification code requests to Convex with origin and payload checks. It loads the proxy on its first request, so that the first page request in a new Worker isolate does not load Better Auth with the router. */
export const Route = createFileRoute("/api/verification-code")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { proxyVerificationCodeRequest } = await import("@/lib/auth-server");

        return await proxyVerificationCodeRequest(
          { request, route: "/api/verification-code" },
          getRequestIP(),
        );
      },
    },
  },
});
