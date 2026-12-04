import { createFileRoute } from "@tanstack/react-router";
import { proxyAuthRequest } from "@/lib/auth-server";
import { MCP_DISCOVERY_PATHS } from "@/shared/mcp";

const discoveryPaths = new Set<string>(MCP_DISCOVERY_PATHS);

export const Route = createFileRoute("/.well-known/$")({
  server: {
    handlers: {
      GET: ({ request }) =>
        discoveryPaths.has(new URL(request.url).pathname)
          ? proxyAuthRequest(request)
          : new Response(null, { status: 404 }),
    },
  },
});
