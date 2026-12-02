import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PUBLIC_EVENT_PAGE_SIZE } from "@/shared/limits";

export const orgPageQuery = convexQuery(api.organizations.getPublicPage, {});

export const publicEventsQuery = (today: number, cursor: string | null) =>
  convexQuery(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: PUBLIC_EVENT_PAGE_SIZE, cursor },
    today,
  });
