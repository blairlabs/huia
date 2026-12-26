import { createFileRoute } from "@tanstack/react-router";
import { getRequestIP } from "@tanstack/react-start/server";
import { MCP_DISCOVERY_PATHS } from "@/shared/mcp";

const discoveryPaths = new Set<string>(MCP_DISCOVERY_PATHS);

/** Server route forwarding allowed MCP OAuth well-known discovery paths to the auth proxy and returning 404 otherwise. It loads the proxy on its first request, so that the first page request in a new Worker isolate does not load Better Auth with the router. */
export const Route = createFileRoute("/.well-known/$")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!discoveryPaths.has(new URL(request.url).pathname)) {
          return new Response(null, { status: 404 });
        }

        const { proxyAuthRequest } = await import("@/lib/auth-server");

        return await proxyAuthRequest({ request, route: "/.well-known/$" }, getRequestIP());
      },
    },
  },
});
