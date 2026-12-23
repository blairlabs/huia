import { createFileRoute } from "@tanstack/react-router";
import { getRequestIP } from "@tanstack/react-start/server";
import { proxyVerificationCodeRequest } from "@/lib/auth-server";

/** Server POST route proxying public Verification code requests to Convex with origin and payload checks. */
export const Route = createFileRoute("/api/verification-code")({
  server: {
    handlers: {
      POST: ({ request }) =>
        proxyVerificationCodeRequest({ request, route: "/api/verification-code" }, getRequestIP()),
    },
  },
});
