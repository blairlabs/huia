import { createFileRoute } from "@tanstack/react-router";
import { env } from "@/lib/env";
import { robotsTxt } from "@/lib/seo";

/** Public `robots.txt` route advertising crawler rules and the sitemap URL. */
export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: () =>
        new Response(robotsTxt(env.VITE_APP_URL), {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
          },
        }),
    },
  },
});
