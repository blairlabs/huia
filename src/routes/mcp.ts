import { createFileRoute } from "@tanstack/react-router";
import { Effect, Match } from "effect";
import { handleLiveMcpRequest } from "@/features/mcp/mcp-http-handler";
import { requireConvexSiteUrl } from "@/lib/auth-server";
import { env } from "@/lib/env";
import { runServerRoute } from "@/lib/server-runtime";

async function serveMcp({ request }: { request: Request }) {
  return await runServerRoute(
    Effect.flatMap(Effect.fromResult(requireConvexSiteUrl()), (convexSiteUrl) =>
      Effect.promise(
        async () =>
          await handleLiveMcpRequest(request, {
            appUrl: env.VITE_APP_URL.replace(/\/+$/, ""),
            convexUrl: env.VITE_CONVEX_URL,
            convexSiteUrl,
          }),
      ),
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

/** Server route handling MCP HTTP requests for connected AI assistants. */
export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      ANY: serveMcp,
    },
  },
});
