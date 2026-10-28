import { isNotFound, notFound } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { api } from "@/convex/_generated/api";
import { PUBLIC_EVENT_PAGE_SIZE } from "@/convex/lib/limits";
import { todayAsUtcMidnight } from "@/hooks/use-today";
import { env } from "./env";

// Preloads the public pages with Convex's own SSR helper during the server
// render, so the description is in the HTML before hydration. The functions are
// isomorphic: the client branches return null, because client navigation keeps
// rendering from the live Convex queries instead of paying a server round trip.

/**
 * The organisation page and its first page of public Events. The organisation
 * is preloaded as a `Preloaded` payload for `usePreloadedQuery`, while the
 * Events list is a snapshot because Convex has no preloaded paginated query.
 */
export const loadPublicOrgPage = createIsomorphicFn()
  .server(async () => {
    try {
      const { preloadQuery, preloadedQueryResult } = await import("convex/nextjs");
      const url = env.VITE_CONVEX_URL;

      const [page, events] = await Promise.all([
        preloadQuery(api.organizations.getPublicPage, {}, { url }),
        preloadQuery(
          api.organizations.listPublicEvents,
          {
            paginationOpts: { numItems: PUBLIC_EVENT_PAGE_SIZE, cursor: null },
            today: todayAsUtcMidnight(),
          },
          { url },
        ),
      ]);

      if (preloadedQueryResult(page) === null) throw notFound();

      return { page, events: preloadedQueryResult(events) };
    } catch (error) {
      if (isNotFound(error)) throw error;

      console.error("Failed to preload the public organisation page", error);

      return null;
    }
  })
  .client(() => null);

/** A public Event by slug and everything its page renders, or a 404. */
export const loadPublicEventPage = createIsomorphicFn()
  .server(async ({ eventSlug }: { eventSlug: string }) => {
    try {
      const { preloadQuery, preloadedQueryResult } = await import("convex/nextjs");

      const page = await preloadQuery(
        api.events.getPublic,
        { eventSlug },
        { url: env.VITE_CONVEX_URL },
      );

      if (preloadedQueryResult(page) === null) throw notFound();

      return page;
    } catch (error) {
      if (isNotFound(error)) throw error;

      console.error(`Failed to preload the public event ${eventSlug}`, error);

      return null;
    }
  })
  .client(() => null);
