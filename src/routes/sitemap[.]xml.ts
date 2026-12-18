import { createFileRoute } from "@tanstack/react-router";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { env } from "@/lib/env";
import { sitemapXml } from "@/lib/seo";

/** Public XML sitemap route listing the Organisation page and public Event URLs. */
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const sitemap = await new ConvexHttpClient(env.VITE_CONVEX_URL).query(
          api.organizations.getSitemap,
        );

        const entries = sitemap
          ? [
              { path: "/", updatedAt: sitemap.updatedAt },
              ...sitemap.events.map((event) => ({
                path: `/events/${event.slug}`,
                updatedAt: event.updatedAt,
              })),
            ]
          : [];

        return new Response(sitemapXml(env.VITE_APP_URL, entries), {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
