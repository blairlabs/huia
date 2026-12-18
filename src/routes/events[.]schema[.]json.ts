import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { env } from "@/lib/env";
import { absoluteAppUrl, PUBLIC_CORS_HEADERS } from "@/lib/seo";
import { eventFeedJsonSchema } from "@/shared/event-feed-json";

const eventFeedJsonSchemaDocument = z.toJSONSchema(eventFeedJsonSchema, { io: "output" });

/** Public JSON Schema route describing the `/events.json` Event feed format. */
export const Route = createFileRoute("/events.schema.json")({
  server: {
    handlers: {
      GET: () =>
        Response.json(
          {
            ...eventFeedJsonSchemaDocument,
            $id: absoluteAppUrl(env.VITE_APP_URL, "/events.schema.json"),
          },
          {
            headers: {
              ...PUBLIC_CORS_HEADERS,
              "Cache-Control": "public, max-age=3600",
            },
          },
        ),
    },
  },
});
