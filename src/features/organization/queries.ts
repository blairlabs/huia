import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PUBLIC_EVENT_PAGE_SIZE } from "@/shared/limits";

/** Convex query options for the Organisation page's public Organisation data. */
export const orgPageQuery = convexQuery(api.organizations.getPublicPage, {});

/** Convex query options for one page of upcoming public Events on or after `today` (UTC-midnight milliseconds) for the given pagination cursor. */
export const publicEventsQuery = (today: number, cursor: string | null) =>
  convexQuery(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: PUBLIC_EVENT_PAGE_SIZE, cursor },
    today,
  });
