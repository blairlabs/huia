import { createFileRoute } from "@tanstack/react-router";
import { Effect, Match } from "effect";
import { api } from "@/convex/_generated/api";
import { ConvexPublicClient, convexQueryErrorStatus } from "@/lib/convex-public-client";
import { env } from "@/lib/env";
import { sitemapXml } from "@/lib/seo";
import { runServerRoute } from "@/lib/server-runtime";

/** Public XML sitemap route listing the Organisation page and public Event URLs. */
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        await runServerRoute(
          { request, route: "/sitemap.xml" },
          Effect.map(
            Effect.flatMap(ConvexPublicClient, (convex) =>
              convex.query(api.organizations.getSitemap),
            ),
            (sitemap) => {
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
          ),
          (error) =>
            Match.valueTags(error, {
              ConvexQueryError: (queryError) => {
                const status = convexQueryErrorStatus(queryError);

                return new Response(
                  status === 503
                    ? "Sitemap unavailable. Try again later."
                    : "Sitemap failed. Contact the organisation.",
                  { status },
                );
              },
            }),
        ),
    },
  },
});
