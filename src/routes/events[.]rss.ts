import { createFileRoute } from "@tanstack/react-router";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { eventFeedXml } from "@/features/organisation/event-feed";
import { env } from "@/lib/env";

export const Route = createFileRoute("/events.rss")({
  server: {
    handlers: {
      GET: async () => {
        const now = Date.now();

        const feed = await new ConvexHttpClient(env.VITE_CONVEX_URL).query(
          api.organizations.getEventFeed,
          { now },
        );

        if (!feed) return new Response("Not found", { status: 404 });

        return new Response(eventFeedXml(env.VITE_APP_URL, feed, now), {
          headers: {
            "Content-Type": "application/rss+xml; charset=utf-8",
            "Cache-Control": "public, max-age=900",
          },
        });
      },
    },
  },
});
