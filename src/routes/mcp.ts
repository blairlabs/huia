import { createFileRoute } from "@tanstack/react-router";
import { Effect, Match } from "effect";
import { env } from "@/lib/env";
import { runServerRoute } from "@/lib/server-runtime";

async function serveMcp({ request }: { request: Request }) {
  const [{ handleLiveMcpRequest }, { requireConvexSiteUrl }] = await Promise.all([
    import("@/features/mcp/mcp-http-handler"),
    import("@/lib/auth-server"),
  ]);

  return await runServerRoute(
    { request, route: "/mcp" },
    Effect.flatMap(Effect.fromResult(requireConvexSiteUrl()), (convexSiteUrl) =>
      handleLiveMcpRequest(request, {
        appUrl: env.VITE_APP_URL.replace(/\/+$/, ""),
        convexUrl: env.VITE_CONVEX_URL,
        convexSiteUrl,
      }),
    ),
    (error) =>
      Match.valueTags(error, {
        ServerConfigError: () =>
          Response.json(
            { message: "AI assistants aren't available right now. Try again later." },
            { status: 503 },
          ),
      }),
  );
}

/** Server route handling MCP HTTP requests for connected AI assistants. It loads the MCP handler on its first request, so that the first page request in a new Worker isolate does not load MCP and Better Auth with the router. */
export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      ANY: serveMcp,
    },
  },
});
