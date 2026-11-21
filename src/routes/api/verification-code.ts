import { createFileRoute } from "@tanstack/react-router";
import { proxyVerificationCodeRequest } from "@/lib/auth-server";

export const Route = createFileRoute("/api/verification-code")({
  server: {
    handlers: {
      POST: ({ request }) => proxyVerificationCodeRequest(request),
    },
  },
});
