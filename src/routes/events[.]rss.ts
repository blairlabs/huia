import { createFileRoute } from "@tanstack/react-router";
import { Effect, Match } from "effect";
import { eventFeedXml } from "@/features/organization/event-feed";
import { fetchEventFeed } from "@/features/organization/fetch-event-feed";
import { convexQueryErrorStatus } from "@/lib/convex-public-client";
import { env } from "@/lib/env";
import { runServerRoute } from "@/lib/server-runtime";

/** Public RSS Event feed route returning upcoming non-Draft Events as RSS XML. */
export const Route = createFileRoute("/events.rss")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const now = Date.now();

        return await runServerRoute(
          { request, route: "/events.rss" },
          Effect.map(fetchEventFeed(now), (feed) => {
            if (!feed) return new Response("Not found", { status: 404 });

            return new Response(eventFeedXml(env.VITE_APP_URL, feed, now), {
              headers: {
                "Content-Type": "application/rss+xml; charset=utf-8",
                "Cache-Control": "public, max-age=900",
              },
            });
          }),
          (error) =>
            Match.valueTags(error, {
              ConvexQueryError: (queryError) => {
                const status = convexQueryErrorStatus(queryError);

                return new Response(
                  status === 503
                    ? "Event feed unavailable. Try again later."
                    : "Event feed failed. Contact the organisation.",
                  { status },
                );
              },
            }),
        );
      },
    },
  },
});
