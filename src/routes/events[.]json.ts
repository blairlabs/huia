import { createFileRoute } from "@tanstack/react-router";
import { eventFeedJson } from "@/features/organization/event-feed-json";
import { fetchEventFeed } from "@/features/organization/fetch-event-feed";
import { env } from "@/lib/env";
import { PUBLIC_CORS_HEADERS } from "@/lib/seo";

/** Public JSON Event feed route returning upcoming non-Draft Events with CORS and short-lived caching. */
export const Route = createFileRoute("/events.json")({
  server: {
    handlers: {
      GET: async () => {
        const feed = await fetchEventFeed(Date.now());

        if (!feed) {
          return Response.json(
            { error: "Not found" },
            { status: 404, headers: PUBLIC_CORS_HEADERS },
          );
        }

        return Response.json(eventFeedJson(env.VITE_APP_URL, feed), {
          headers: {
            ...PUBLIC_CORS_HEADERS,
            "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
          },
        });
      },
    },
  },
});
