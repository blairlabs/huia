import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { PUBLIC_EVENT_PAGE_SIZE } from "@/convex/lib/limits";
import { env } from "./env";

// Reads the public pages from Convex while the server renders, so their
// descriptions are in the HTML before hydration. Only the route loaders import
// this module, and only during a server render; the client keeps rendering
// from its own Convex queries.

function publicClient() {
  return new ConvexHttpClient(env.VITE_CONVEX_URL);
}

/** The organisation shown on the public page, or null when there is none. */
export async function loadPublicOrgPage() {
  return await publicClient().query(api.organizations.getPublicPage, {});
}

/** The first page of public Events, matching the client's first query page. */
export async function loadPublicEventsPage({ today }: { today: number }) {
  return await publicClient().query(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: PUBLIC_EVENT_PAGE_SIZE, cursor: null },
    today,
  });
}

/** A public Event by slug and everything its page renders, or null when missing. */
export async function loadPublicEventPage({ eventSlug }: { eventSlug: string }) {
  return await publicClient().query(api.events.getPublic, { eventSlug });
}
