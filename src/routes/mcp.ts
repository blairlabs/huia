import { createFileRoute } from "@tanstack/react-router";
import { handleLiveMcpRequest } from "@/features/mcp/mcp-http-handler";
import { requireConvexSiteUrl } from "@/lib/auth-server";
import { env } from "@/lib/env";

function serveMcp({ request }: { request: Request }) {
  return handleLiveMcpRequest(request, {
    appUrl: env.VITE_APP_URL.replace(/\/+$/, ""),
    convexUrl: env.VITE_CONVEX_URL,
    convexSiteUrl: requireConvexSiteUrl(),
  });
}

/** Server route handling MCP HTTP requests for connected AI assistants. */
export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      ANY: serveMcp,
    },
  },
});
