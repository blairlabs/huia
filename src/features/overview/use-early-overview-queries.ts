import { useEffect } from "react";
import { useConvex } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { PageConvexToken } from "@/lib/page-convex-token";

/** How long the early queries stay subscribed for the overview's own to take over, on a slow phone too. */
const EARLY_QUERY_MS = 30_000;

/**
 * Asks Convex for everything the overview shows as soon as a page that opens on it connects, rather
 * than one answer after another. Convex signs in with the page's token before it asks, so a page
 * without one asks as usual.
 *
 * Only Convex's own client keeps the answers, for the overview's queries to pick up. A refusal, such
 * as a Helper's for the registrations, therefore never reaches the screen or the query cache.
 */
export function useEarlyOverviewQueries(pageConvexToken: PageConvexToken): void {
  const convex = useConvex();

  useEffect(() => {
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- The page load itself is the event, and Convex has the token only once the provider's effects ran.
    if (!pageConvexToken.value || window.location.pathname !== "/dashboard") return;

    for (const query of [
      api.users.current,
      api.memberships.current,
      api.organizations.get,
      api.events.queries.workingSetForOrg,
      api.analytics.dailyRegistrationsForOrg,
    ]) {
      convex.prewarmQuery({ query, args: {}, extendSubscriptionFor: EARLY_QUERY_MS });
    }
  }, [convex, pageConvexToken]);
}
