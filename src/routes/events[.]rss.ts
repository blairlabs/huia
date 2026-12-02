import { createFileRoute } from "@tanstack/react-router";
import { eventFeedXml } from "@/features/organization/event-feed";
import { fetchEventFeed } from "@/features/organization/fetch-event-feed";
import { env } from "@/lib/env";

export const Route = createFileRoute("/events.rss")({
  server: {
    handlers: {
      GET: async () => {
        const now = Date.now();
        const feed = await fetchEventFeed(now);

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
