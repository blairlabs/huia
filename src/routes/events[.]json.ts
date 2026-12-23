import { createFileRoute } from "@tanstack/react-router";
import { Effect, Match } from "effect";
import { eventFeedJson } from "@/features/organization/event-feed-json";
import { fetchEventFeed } from "@/features/organization/fetch-event-feed";
import { convexQueryErrorStatus } from "@/lib/convex-public-client";
import { env } from "@/lib/env";
import { PUBLIC_CORS_HEADERS } from "@/lib/seo";
import { runServerRoute } from "@/lib/server-runtime";

/** Public JSON Event feed route returning upcoming non-Draft Events with CORS and short-lived caching. */
export const Route = createFileRoute("/events.json")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        await runServerRoute(
          { request, route: "/events.json" },
          Effect.map(fetchEventFeed(Date.now()), (feed) => {
            if (!feed) {
              return Response.json(
                {
                  error:
                    "Not found: this site has no organisation yet. Try again once it is set up.",
                },
                { status: 404, headers: PUBLIC_CORS_HEADERS },
              );
            }

            return Response.json(eventFeedJson(env.VITE_APP_URL, feed), {
              headers: {
                ...PUBLIC_CORS_HEADERS,
                "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
              },
            });
          }),
          (error) =>
            Match.valueTags(error, {
              ConvexQueryError: (queryError) => {
                const status = convexQueryErrorStatus(queryError);

                return Response.json(
                  {
                    error:
                      status === 503
                        ? "Event feed unavailable. Try again later."
                        : "Event feed failed. Contact the organisation.",
                  },
                  { status, headers: PUBLIC_CORS_HEADERS },
                );
              },
            }),
        ),
    },
  },
});
